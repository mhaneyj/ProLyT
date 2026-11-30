-- Fully signed up = an active membership (when the program requires one) and a verified age (when it checks age at registration).
-- Until then an athlete can have a free ProLyt profile and be connected to the program, but cannot be put on a team or book sessions.
alter table orgs add column if not exists require_membership boolean not null default false;
update orgs set require_membership = true where slug = 'gamefit-loomis';

-- Null when the athlete is fully signed up; otherwise the plain-language reason shown to the family or coach.
create or replace function signup_gap(p_athlete uuid, p_org uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare o record;
begin
  select require_membership, age_check_at_registration into o from orgs where id = p_org;
  if o.require_membership and not exists (
       select 1 from memberships m join plans p on p.id = m.plan_id
       where m.athlete_id = p_athlete and p.org_id = p_org and m.status in ('active', 'past_due')) then
    return 'Choose and pay for a membership to join this program''s teams and sessions.';
  end if;
  if o.age_check_at_registration and not exists (select 1 from athletes where id = p_athlete and age_verified_at is not null) then
    return 'The athlete''s age has to be verified first. Upload a birth certificate, passport or ID from their profile; a coach will check it.';
  end if;
  return null;
end $$;
grant execute on function signup_gap(uuid, uuid) to authenticated;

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
  if coalesce(s.price_cents, 0) > 0 then raise exception 'Paid sessions are booked by your coach for now'; end if;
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


create or replace function set_team_member(p_team uuid, p_athlete uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare t teams%rowtype;
begin
  select * into t from teams where id = p_team;
  if t.id is null or not has_perm(t.org_id, 'roster.manage') then raise exception 'You can''t manage this team'; end if;
  if not athlete_in_org(p_athlete, t.org_id) then raise exception 'Add the athlete to your program first'; end if;
  if p_on then
    if signup_gap(p_athlete, t.org_id) is not null then raise exception '%', signup_gap(p_athlete, t.org_id); end if;
    if exists (select 1 from stints where athlete_id = p_athlete and team_id = p_team and ended_on is null) then return; end if;
    -- An open program entry with no team yet becomes this team; otherwise a new entry starts.
    update stints set team_id = p_team, level = coalesce(level, t.level)
      where id = (select id from stints where athlete_id = p_athlete and org_id = t.org_id and team_id is null and ended_on is null and source = 'org' limit 1);
    if not found then
      insert into stints (athlete_id, org_id, team_id, level, started_on, source, created_by, position)
      select p_athlete, t.org_id, p_team, t.level, current_date, 'org', auth.uid(), a.position from athletes a where a.id = p_athlete;
    end if;
  else
    update stints set ended_on = greatest(started_on, current_date) where athlete_id = p_athlete and team_id = p_team and ended_on is null;
  end if;
end $$;

