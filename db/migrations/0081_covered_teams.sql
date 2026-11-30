-- Covered teams: a team the program has flagged as funded another way (a school, a field-use partner, a sponsor).
-- Athletes on a covered team need no membership. Age verification still applies. Families request a spot; a roster manager approves.
alter table teams add column if not exists covered boolean not null default false;
alter table teams add column if not exists covered_note text;

create table if not exists team_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  team_id uuid not null references teams(id) on delete cascade,
  athlete_id uuid not null references athletes(id) on delete cascade,
  requested_by uuid not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid
);
create unique index if not exists team_requests_open on team_requests (team_id, athlete_id) where status = 'pending';
alter table team_requests enable row level security;
drop policy if exists team_requests_read on team_requests;
create policy team_requests_read on team_requests for select using (is_guardian(athlete_id) or has_perm(org_id, 'roster.manage'));
grant select on team_requests to authenticated;

-- signup_gap now knows which team the athlete is joining: a covered team waives the membership, never the age check.
drop function if exists signup_gap(uuid, uuid);
create or replace function signup_gap(p_athlete uuid, p_org uuid, p_team uuid default null) returns text
language plpgsql stable security definer set search_path = public as $$
declare o record; v_cov boolean := false;
begin
  select require_membership, age_check_at_registration into o from orgs where id = p_org;
  if p_team is not null then select coalesce(t.covered, false) into v_cov from teams t where id = p_team and org_id = p_org; end if;
  if o.require_membership and not v_cov and not exists (
       select 1 from memberships m join plans p on p.id = m.plan_id
       where m.athlete_id = p_athlete and p.org_id = p_org and m.status in ('active', 'past_due')) then
    return 'Choose and pay for a membership to join this program''s teams and sessions.';
  end if;
  if o.age_check_at_registration and not exists (select 1 from athletes where id = p_athlete and age_verified_at is not null) then
    return 'The athlete''s age has to be verified first. Upload a birth certificate, passport or ID from their profile; a coach will check it.';
  end if;
  return null;
end $$;
grant execute on function signup_gap(uuid, uuid, uuid) to authenticated;

create or replace function set_team_covered(p_team uuid, p_on boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare t teams%rowtype;
begin
  select * into t from teams where id = p_team;
  if t.id is null or not has_perm(t.org_id, 'roster.manage') then raise exception 'You can''t manage this team'; end if;
  update teams set covered = p_on, covered_note = nullif(trim(coalesce(p_note, '')), '') where id = p_team;
end $$;
grant execute on function set_team_covered(uuid, boolean, text) to authenticated;

create or replace function request_covered_team(p_athlete uuid, p_team uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t teams%rowtype;
begin
  if not is_guardian(p_athlete) then raise exception 'Only a parent or guardian can ask'; end if;
  select * into t from teams where id = p_team;
  if t.id is null or not t.covered then raise exception 'That team is not open to free membership'; end if;
  if not athlete_in_org(p_athlete, t.org_id) then raise exception 'Connect your athlete to this program first'; end if;
  insert into team_requests (org_id, team_id, athlete_id, requested_by) values (t.org_id, p_team, p_athlete, auth.uid())
    on conflict (team_id, athlete_id) where status = 'pending' do nothing;
end $$;
grant execute on function request_covered_team(uuid, uuid) to authenticated;

create or replace function decide_team_request(p_request uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r team_requests%rowtype;
begin
  select * into r from team_requests where id = p_request and status = 'pending' for update;
  if r.id is null or not has_perm(r.org_id, 'roster.manage') then raise exception 'You can''t decide this request'; end if;
  if p_approve then perform set_team_member(r.team_id, r.athlete_id, true); end if;
  update team_requests set status = case when p_approve then 'approved' else 'declined' end, decided_at = now(), decided_by = auth.uid() where id = p_request;
end $$;
grant execute on function decide_team_request(uuid, boolean) to authenticated;

create or replace function set_team_member(p_team uuid, p_athlete uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare t teams%rowtype;
begin
  select * into t from teams where id = p_team;
  if t.id is null or not has_perm(t.org_id, 'roster.manage') then raise exception 'You can''t manage this team'; end if;
  if not athlete_in_org(p_athlete, t.org_id) then raise exception 'Add the athlete to your program first'; end if;
  if p_on then
    if signup_gap(p_athlete, t.org_id, p_team) is not null then raise exception '%', signup_gap(p_athlete, t.org_id, p_team); end if;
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
