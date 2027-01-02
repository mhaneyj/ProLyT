-- Families message the program in the app, and an AI front desk answers the easy questions first.
-- The front desk posts in the family's own conversation (parents always see it), never charges, never changes a
-- booking or plan, and hands anything it can't answer from the program's real data to the owners and coaches.

-- The front desk's own sign-in identity. Nobody can sign in as it: the address can't receive mail.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000a1a1', 'front-desk@assistant.invalid')
  on conflict do nothing;
update profiles set full_name = 'Front desk (AI)' where id = '00000000-0000-0000-0000-00000000a1a1';

create or replace function front_desk_id() returns uuid language sql immutable as $$ select '00000000-0000-0000-0000-00000000a1a1'::uuid $$;

-- A front-desk answer that passes the question to staff.
alter table messages add column if not exists handoff boolean not null default false;

-- A parent (or an adult athlete) opens their own conversation with the program. Before, only coaches could start one.
create or replace function family_open_thread(p_org uuid, p_athlete uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if coalesce((select (features->>'messaging')::boolean from orgs where id = p_org), true) is false then
    raise exception 'Messaging is turned off for this program';
  end if;
  if not exists (select 1 from program_athletes where org_id = p_org and athlete_id = p_athlete and status = 'active') then
    raise exception 'That athlete isn''t in this program';
  end if;
  if not (is_guardian(p_athlete) or (is_self(p_athlete) and athlete_can_message(p_athlete))) then
    raise exception 'Only a parent can message the program about this athlete';
  end if;
  select id into v_id from threads where org_id = p_org and athlete_id = p_athlete and kind = 'athlete';
  if v_id is null then
    insert into threads (org_id, kind, athlete_id, created_by) values (p_org, 'athlete', p_athlete, auth.uid()) returning id into v_id;
  end if;
  return v_id;
end $$;
grant execute on function family_open_thread(uuid, uuid) to authenticated;

-- The front desk posts. Server only.
create or replace function front_desk_post(p_thread uuid, p_body text, p_handoff boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if coalesce(length(trim(p_body)), 0) = 0 then return null; end if;
  if not exists (select 1 from threads where id = p_thread and kind = 'athlete') then return null; end if;
  insert into messages (thread_id, sender_id, body, handoff) values (p_thread, front_desk_id(), left(trim(p_body), 2000), p_handoff)
    returning id into v_id;
  update threads set last_message_at = now() where id = p_thread;
  insert into audit_log (actor, action, target, detail) values (null, 'front_desk_reply', p_thread::text, jsonb_build_object('handoff', p_handoff));
  return v_id;
end $$;
revoke all on function front_desk_post(uuid, text, boolean) from public, anon, authenticated;

-- Label the front desk in conversations.
create or replace function thread_feed(p_thread uuid, p_limit int default 200)
returns table (id uuid, sender_id uuid, sender_name text, sender_kind text, body text, created_at timestamptz, mine boolean)
language sql stable security definer set search_path = public as $$
  select * from (
    select m.id, m.sender_id, coalesce(nullif(p.full_name, ''), ''),
      case when m.sender_id = front_desk_id() then 'Assistant'
           when exists (select 1 from org_members om where om.org_id = t.org_id and om.user_id = m.sender_id and om.role in ('owner', 'coach')) then 'Coach'
           when exists (select 1 from athletes x where x.user_id = m.sender_id) and not exists (select 1 from guardians g where g.user_id = m.sender_id) then 'Athlete'
           else 'Parent' end,
      m.body, m.created_at, m.sender_id = auth.uid()
    from messages m join threads t on t.id = m.thread_id left join profiles p on p.id = m.sender_id
    where m.thread_id = p_thread and m.deleted_at is null and thread_role(p_thread) is not null
    order by m.created_at desc limit least(greatest(p_limit, 1), 500)
  ) x order by created_at;
$$;

-- Needs a reply: the family spoke last, or the front desk handed it over, and no coach has answered since.
create or replace function threads_needing_reply() returns setof uuid
language sql stable security definer set search_path = public as $$
  select t.id from threads t
  cross join lateral (select m.sender_id, m.handoff from messages m where m.thread_id = t.id and m.deleted_at is null order by m.created_at desc limit 1) last
  where t.kind = 'athlete' and is_staff(t.org_id)
    and not exists (select 1 from org_members om where om.org_id = t.org_id and om.role in ('owner', 'coach') and om.user_id = last.sender_id)
    and (last.sender_id <> front_desk_id() or last.handoff);
$$;

-- Everything the front desk may know to answer one family: this program's places, plans and the athlete's own schedule.
-- Only the athlete's first name, age, plan and bookings: no other family's data.
create or replace function front_desk_context(p_thread uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with t as (select * from threads where id = p_thread and kind = 'athlete'),
  a as (select x.* from athletes x, t where x.id = t.athlete_id)
  select jsonb_build_object(
    'program', (select o.name from orgs o, t where o.id = t.org_id),
    'today', to_char(now() at time zone 'America/Los_Angeles', 'Dy Mon DD YYYY'),
    'athlete', (select jsonb_build_object('first_name', a.first_name, 'age', age_on(a.birth_date), 'grade', grade_of(a.grad_year),
        'age_verified', a.age_verified_at is not null) from a),
    'plan', (select jsonb_build_object('name', pl.plan, 'sessions_per_week', pl.per_week, 'status', pl.status)
        from t, athlete_plan(t.athlete_id, t.org_id) pl),
    'plans', (select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'price', '$' || (p.price_cents / 100), 'sessions_per_week', p.sessions_per_week,
        'description', p.description, 'includes', p.includes, 'class_only', p.class_only) order by p.sort, p.price_cents), '[]')
        from plans p, t where p.org_id = t.org_id and p.active),
    'locations', (select coalesce(jsonb_agg(jsonb_build_object('name', l.name, 'address', l.address, 'notes', l.notes) order by l.sort), '[]')
        from program_locations l, t where l.org_id = t.org_id and l.active),
    'upcoming', (select coalesce(jsonb_agg(jsonb_build_object(
          'title', s.title, 'when', to_char(s.starts_at at time zone 'America/Los_Angeles', 'Dy Mon DD, HH12:MI AM'),
          'ends', to_char(s.ends_at at time zone 'America/Los_Angeles', 'HH12:MI AM'), 'where', s.location,
          'kind', s.kind, 'price', case when s.price_cents is not null then '$' || (s.price_cents / 100) end,
          'min_age', s.min_age, 'booked', exists (select 1 from session_athletes sa where sa.session_id = s.id and sa.athlete_id = t.athlete_id),
          'canceled', s.canceled_at is not null) order by s.starts_at), '[]')
        from t, sessions s where s.org_id = t.org_id and s.starts_at > now() and s.starts_at < now() + interval '21 days'
          and s.kind in ('group', 'camp')),
    'recent', (select coalesce(jsonb_agg(jsonb_build_object('from', r.kind, 'text', r.body) order by r.created_at), '[]') from (
        select m.body, m.created_at,
          case when m.sender_id = front_desk_id() then 'front_desk'
               when exists (select 1 from org_members om, t where om.org_id = t.org_id and om.user_id = m.sender_id and om.role in ('owner', 'coach')) then 'coach'
               else 'family' end kind
        from messages m, t where m.thread_id = t.id and m.deleted_at is null order by m.created_at desc limit 12) r))
  from t;
$$;
revoke all on function front_desk_context(uuid) from public, anon, authenticated;
