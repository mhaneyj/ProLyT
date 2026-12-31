-- Coach slots: coaches choose their own schedule.
-- An owner adds slots to the sessions that need coaches (by position, with how many coaches each needs).
-- Coaches claim open slots one date at a time or a whole month at once. A session with no slots
-- (a class one person runs, like Lem's Wednesday class) needs no coaches and never shows up to claim.
-- Any coach who claimed a slot is paid for that group session when its first athlete is checked in.

create table if not exists session_coach_slots (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs (id) on delete cascade,
  session_id uuid not null references sessions (id) on delete cascade,
  pos text not null check (pos ~ '^[a-z0-9_]{2,20}$'),
  needed int not null check (needed between 1 and 10),
  created_at timestamptz not null default now(),
  unique (session_id, pos)
);
create index if not exists session_coach_slots_org on session_coach_slots (org_id);

-- Extra pay per session for coaching a 7v7 team (slots whose position starts with 7v7), on top of the session rate.
alter table orgs add column if not exists slot_bonus_7v7_cents int not null default 0 check (slot_bonus_7v7_cents between 0 and 100000);

create table if not exists session_coach_claims (
  slot_id uuid not null references session_coach_slots (id) on delete cascade,
  session_id uuid not null references sessions (id) on delete cascade,
  coach_id uuid not null references auth.users (id) on delete cascade,
  claimed_at timestamptz not null default now(),
  primary key (slot_id, coach_id),
  unique (session_id, coach_id)            -- one position per coach per session
);
create index if not exists session_coach_claims_coach on session_coach_claims (coach_id);

alter table session_coach_slots enable row level security;
alter table session_coach_claims enable row level security;
drop policy if exists coach_slots_staff_read on session_coach_slots;
create policy coach_slots_staff_read on session_coach_slots for select using (is_staff(org_id));
drop policy if exists coach_claims_staff_read on session_coach_claims;
create policy coach_claims_staff_read on session_coach_claims for select
  using (exists (select 1 from sessions s where s.id = session_id and is_staff(s.org_id)));
-- Every change goes through the functions below.
revoke insert, update, delete on session_coach_slots from authenticated;
revoke insert, update, delete on session_coach_claims from authenticated;
grant select on session_coach_slots, session_coach_claims to authenticated;

-- Owner: set how many coaches a position needs on each of these sessions (0 removes the slot).
create or replace function set_coach_slots(p_sessions uuid[], p_position text, p_needed int)
returns int language plpgsql security definer set search_path = public as $$
declare s record; v_claimed int; v_n int := 0;
begin
  if p_position is null or p_position !~ '^[a-z0-9_]{2,20}$' then raise exception 'Pick a position'; end if;
  if p_needed is null or p_needed < 0 or p_needed > 10 then raise exception 'Coaches needed must be 0 to 10'; end if;
  for s in select * from sessions where id = any (p_sessions) loop
    if not has_perm(s.org_id, 'sessions.manage_all') then raise exception 'Only the program owner can set coach slots'; end if;
    if p_needed = 0 then
      if exists (select 1 from session_coach_claims c join session_coach_slots sl on sl.id = c.slot_id
                 where sl.session_id = s.id and sl.pos = p_position) then
        raise exception 'A coach already claimed % on %. Remove them first.', p_position, to_char(s.starts_at at time zone 'America/Los_Angeles', 'Dy Mon DD');
      end if;
      delete from session_coach_slots where session_id = s.id and pos = p_position;
    else
      select count(*) into v_claimed from session_coach_claims c join session_coach_slots sl on sl.id = c.slot_id
        where sl.session_id = s.id and sl.pos = p_position;
      if v_claimed > p_needed then
        raise exception '% coaches already claimed % on %. Remove some first.', v_claimed, p_position, to_char(s.starts_at at time zone 'America/Los_Angeles', 'Dy Mon DD');
      end if;
      insert into session_coach_slots (org_id, session_id, pos, needed) values (s.org_id, s.id, p_position, p_needed)
      on conflict (session_id, pos) do update set needed = excluded.needed;
    end if;
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'Pick at least one session'; end if;
  return v_n;
end $$;

-- Coach: claim open slots. Full slots, past sessions and sessions where you already hold a position are skipped.
-- Returns how many were claimed. One slot claims exactly that slot (and says why if it can't).
create or replace function claim_coach_slots(p_slots uuid[])
returns int language plpgsql security definer set search_path = public as $$
declare sl record; v_n int := 0; v_one boolean := coalesce(array_length(p_slots, 1), 0) = 1; v_taken int;
begin
  for sl in select x.*, s.starts_at from session_coach_slots x join sessions s on s.id = x.session_id
            where x.id = any (p_slots) order by s.starts_at for update of x loop
    if not has_org_role(sl.org_id, array['coach', 'owner']::member_role[]) then raise exception 'Coaches only'; end if;
    if sl.starts_at < now() then
      if v_one then raise exception 'That session has already started'; end if; continue; end if;
    if exists (select 1 from session_coach_claims where session_id = sl.session_id and coach_id = auth.uid()) then
      if v_one then raise exception 'You already have a spot at this session'; end if; continue; end if;
    select count(*) into v_taken from session_coach_claims where slot_id = sl.id;
    if v_taken >= sl.needed then
      if v_one then raise exception 'That slot just filled up'; end if; continue; end if;
    insert into session_coach_claims (slot_id, session_id, coach_id) values (sl.id, sl.session_id, auth.uid());
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- Coach drops their own slot up to 24 hours before; after that, the owner removes them (and finds a fill-in).
-- Owner removes any coach at any time.
create or replace function drop_coach_slot(p_slot uuid, p_coach uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare sl record; v_coach uuid := coalesce(p_coach, auth.uid());
begin
  select x.*, s.starts_at into sl from session_coach_slots x join sessions s on s.id = x.session_id where x.id = p_slot;
  if not found then raise exception 'Unknown slot'; end if;
  if has_perm(sl.org_id, 'sessions.manage_all') then
    null;
  elsif v_coach = auth.uid() and has_org_role(sl.org_id, array['coach', 'owner']::member_role[]) then
    if sl.starts_at < now() + interval '24 hours' then
      raise exception 'It''s less than 24 hours away. Message the program owner so they can find a fill-in.';
    end if;
  else
    raise exception 'Only the program owner can remove another coach';
  end if;
  delete from session_coach_claims where slot_id = p_slot and coach_id = v_coach;
end $$;

-- Everything a coach or owner needs to see: upcoming sessions that have slots, with who's on each.
create or replace function coach_slot_board(p_org uuid, p_days int default 42)
returns table (session_id uuid, title text, starts_at timestamptz, ends_at timestamptz, location text,
               slot_id uuid, pos text, needed int, filled int, coaches text[], coach_ids uuid[], mine boolean)
language sql stable security definer set search_path = public as $$
  select s.id, s.title, s.starts_at, s.ends_at, s.location, sl.id, sl.pos, sl.needed,
    (select count(*)::int from session_coach_claims c where c.slot_id = sl.id),
    coalesce((select array_agg(coalesce(nullif(p.full_name, ''), u.email) order by c.claimed_at)
              from session_coach_claims c join auth.users u on u.id = c.coach_id left join profiles p on p.id = c.coach_id
              where c.slot_id = sl.id), '{}'),
    coalesce((select array_agg(c.coach_id order by c.claimed_at) from session_coach_claims c where c.slot_id = sl.id), '{}'),
    exists (select 1 from session_coach_claims c where c.slot_id = sl.id and c.coach_id = auth.uid())
  from session_coach_slots sl join sessions s on s.id = sl.session_id
  where sl.org_id = p_org and is_staff(p_org)
    and s.starts_at > now() - interval '6 hours' and s.starts_at < now() + make_interval(days => least(greatest(p_days, 1), 120))
  order by s.starts_at, sl.pos;
$$;

-- Check-in: unchanged, plus every coach who claimed a slot on a group session or camp is paid for it once.
create or replace function check_in(p_session uuid, p_athlete uuid, p_status attendance_status)
returns void language plpgsql security definer set search_path = public as $$
declare s sessions%rowtype; o orgs%rowtype; m org_members%rowtype; v_amount int; v_basis text; v_coach uuid;
begin
  select * into s from sessions where id = p_session;
  if not found then raise exception 'Unknown session'; end if;
  if not is_staff(s.org_id) then raise exception 'Coaches only'; end if;
  if not exists (select 1 from session_athletes where session_id = p_session and athlete_id = p_athlete)
     or not athlete_in_org(p_athlete, s.org_id) then
    raise exception 'Athlete is not booked in this session';
  end if;

  insert into attendance (session_id, athlete_id, status, checked_in_by)
  values (p_session, p_athlete, p_status, auth.uid())
  on conflict (session_id, athlete_id) do update set status = excluded.status,
    checked_in_by = excluded.checked_in_by, checked_in_at = now();

  if p_status <> 'present' then return; end if;
  select * into o from orgs where id = s.org_id;
  for v_coach in
    select s.coach_id where s.coach_id is not null
    union
    select c.coach_id from session_coach_claims c where c.session_id = p_session and s.kind <> 'one_on_one'
  loop
    select * into m from org_members where org_id = s.org_id and user_id = v_coach and role = 'coach';
    -- The session's own coach is paid as before; a slot coach must be on staff as a coach.
    if not found and v_coach is distinct from s.coach_id then continue; end if;
    if m.pay_mode = 'pool' then continue; end if;
    if s.kind = 'one_on_one' then
      v_amount := (coalesce(s.price_cents, 0) * o.one_on_one_coach_share_bps) / 10000;
      v_basis := o.one_on_one_coach_share_bps / 100 || '% of 1-on-1';
    else
      v_amount := coalesce(m.session_rate_cents, o.group_session_rate_cents);
      v_basis := case when m.session_rate_cents is null then 'group session flat rate' else 'group session, set rate' end;
      if o.slot_bonus_7v7_cents > 0 and exists (select 1 from session_coach_claims c join session_coach_slots sl on sl.id = c.slot_id
                                                where c.session_id = p_session and c.coach_id = v_coach and sl.pos like '7v7%') then
        v_amount := v_amount + o.slot_bonus_7v7_cents;
        v_basis := v_basis || ' + 7v7 bonus';
      end if;
    end if;
    insert into coach_earnings (org_id, coach_id, session_id, amount_cents, basis, status)
    values (s.org_id, v_coach, p_session, v_amount, v_basis,
            case when m.pay_type = 'employee' then 'payroll'::earning_status else 'pending'::earning_status end)
    on conflict (coach_id, session_id) do nothing;
  end loop;
end $$;

grant execute on function set_coach_slots(uuid[], text, int) to authenticated;
grant execute on function claim_coach_slots(uuid[]) to authenticated;
grant execute on function drop_coach_slot(uuid, uuid) to authenticated;
grant execute on function coach_slot_board(uuid, int) to authenticated;

-- Monthly pool coaches: a session counts toward their share if they coached it or claimed a shift on it.
create or replace function pool_weights(p_org uuid, p_start timestamptz, p_end timestamptz)
returns table (coach uuid, w numeric, payroll boolean) language sql stable security definer set search_path = public as $$
  select m.user_id,
         m.pool_weight * (select count(distinct s.id) from sessions s
                          where s.org_id = p_org and s.starts_at >= p_start and s.starts_at < p_end
                            and (s.coach_id = m.user_id
                                 or exists (select 1 from session_coach_claims c where c.session_id = s.id and c.coach_id = m.user_id))
                            and exists (select 1 from attendance a where a.session_id = s.id and a.status = 'present')),
         m.pay_type = 'employee'
    from org_members m where m.org_id = p_org and m.role = 'coach' and m.pay_mode = 'pool';
$$;
revoke execute on function pool_weights(uuid, timestamptz, timestamptz) from public, anon, authenticated;
