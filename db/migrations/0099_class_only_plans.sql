-- A class-only plan (Lem's Class) covers only the sessions attached to it, not the general training schedule.
alter table plans add column if not exists class_only boolean not null default false;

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
  if exists (select 1 from athlete_plan(p_athlete, s.org_id) ap join plans pp on pp.id = ap.plan_id where pp.class_only) and not plan_covers(p_session, p_athlete) then
    raise exception 'Your plan covers its own class only. Pick a training plan to book other sessions.';
  end if;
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
