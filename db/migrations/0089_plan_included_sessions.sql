-- A session can be included in a training plan: athletes on that plan (paid up, active) book it free,
-- everyone else keeps paying per session or with a pack credit. Lets a monthly plan cover a paid class.
alter table sessions add column if not exists plan_id uuid references plans (id) on delete set null;

create or replace function plan_covers(p_session uuid, p_athlete uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from sessions s join memberships m on m.plan_id = s.plan_id
                 where s.id = p_session and m.athlete_id = p_athlete and m.status = 'active')
$$;
revoke execute on function plan_covers(uuid, uuid) from public, anon, authenticated;

create or replace function book_session(p_session uuid, p_athlete uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_gap text; s sessions%rowtype; n int; held int; mine boolean; pl record; lim text; due int;
begin
  if not is_guardian(p_athlete) then raise exception 'Only a parent or guardian can book'; end if;
  select * into s from sessions where id = p_session for update;
  if not found then raise exception 'Unknown session'; end if;
  if not athlete_in_org(p_athlete, s.org_id) then raise exception 'Connect your athlete to this program first'; end if;
  v_gap := signup_gap(p_athlete, s.org_id);
  if v_gap is not null then raise exception '%', v_gap; end if;
  if s.starts_at < now() then raise exception 'This session has already started'; end if;
  if coalesce(s.price_cents, 0) > 0 and not plan_covers(p_session, p_athlete) then raise exception 'Paid sessions are booked by your coach for now'; end if;
  if exists (select 1 from session_athletes where session_id = p_session and athlete_id = p_athlete) then return; end if;
  select count(*) into n from session_athletes where session_id = p_session;
  select count(*) into held from session_waitlist where session_id = p_session and status = 'offered' and offer_expires_at > now() and athlete_id <> p_athlete;
  select exists (select 1 from session_waitlist where session_id = p_session and athlete_id = p_athlete and status = 'offered' and offer_expires_at > now()) into mine;
  if s.capacity is not null and n + held >= s.capacity then
    if n >= s.capacity then raise exception 'This session is full'; end if;
    raise exception 'The last spot is being held for a family on the waitlist';
  end if;
  if s.kind = 'group' then
    select * into pl from athlete_plan(p_athlete, s.org_id);
    select plan_limit into lim from orgs where id = s.org_id;
    if pl.per_week is not null and lim in ('block', 'charge') and plan_sessions_booked(p_athlete, s.org_id, s.starts_at) >= pl.per_week then
      due := extra_due(p_session, p_athlete);
      if due is not null then
        raise exception 'This week''s plan sessions are booked. This one is an extra session: pay % to book it.', '$' || trim(to_char(due / 100.0, 'FM999990.00'));
      end if;
      raise exception 'Your % plan includes % session% a week, and this week''s are booked. Ask your coach about an extra session or a bigger plan.',
        pl.plan, pl.per_week, case when pl.per_week = 1 then '' else 's' end;
    end if;
  end if;
  insert into session_athletes (session_id, athlete_id) values (p_session, p_athlete);
  update session_waitlist set status = 'booked' where session_id = p_session and athlete_id = p_athlete and status in ('waiting', 'offered');
end $$;

-- create_sessions gains an optional plan (the old 11-argument form is replaced, not overloaded).
drop function if exists create_sessions(uuid, session_kind, text, text, timestamptz, int, text, uuid, int, int, int);
create or replace function create_sessions(
  p_org uuid, p_kind session_kind, p_program text, p_title text, p_starts timestamptz,
  p_minutes int, p_location text, p_coach uuid, p_capacity int, p_price_cents int, p_weeks int default 1, p_plan uuid default null)
returns int language plpgsql set search_path = public as $$
declare i int;
begin
  if not has_perm(p_org, 'sessions.post') and not has_perm(p_org, 'sessions.manage_all') then
    raise exception 'You don''t have permission to post sessions'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Give the session a name'; end if;
  if p_minutes is null or p_minutes < 15 or p_minutes > 600 then raise exception 'Length must be 15 minutes to 10 hours'; end if;
  if p_weeks is null or p_weeks < 1 or p_weeks > 26 then raise exception 'Repeat 1 to 26 weeks'; end if;
  if p_capacity is not null and p_capacity < 1 then raise exception 'Spots must be at least 1'; end if;
  if p_starts < now() - interval '1 day' then raise exception 'That date has already passed'; end if;
  if p_coach is not null and not exists (
    select 1 from org_members where org_id = p_org and user_id = p_coach and role in ('coach', 'owner')) then
    raise exception 'That coach is not on this program''s staff';
  end if;
  if p_coach is distinct from auth.uid() and not has_perm(p_org, 'sessions.manage_all') then
    raise exception 'Only the program owner can assign another coach';
  end if;
  if p_plan is not null and not has_perm(p_org, 'sessions.manage_all') then raise exception 'Only the program owner can include a session in a plan'; end if;
  if p_plan is not null and not exists (select 1 from plans where id = p_plan and org_id = p_org) then raise exception 'Pick one of this program''s plans'; end if;
  for i in 0 .. p_weeks - 1 loop
    insert into sessions (org_id, kind, program, title, starts_at, ends_at, location, coach_id, capacity, price_cents, plan_id)
    values (p_org, p_kind, p_program, trim(p_title), p_starts + make_interval(weeks => i),
            p_starts + make_interval(weeks => i, mins => p_minutes), nullif(trim(p_location), ''),
            p_coach, p_capacity, nullif(p_price_cents, 0), p_plan);
  end loop;
  return p_weeks;
end $$;
