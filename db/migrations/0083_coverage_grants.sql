-- One coverage model for everyone: a grant covers either one athlete or a whole team (every athlete on it, now and later).
-- Replaces athlete_coverage and the teams.covered flag. Nothing here has shipped to production yet.
create table if not exists coverage_grants (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  athlete_id uuid references athletes(id) on delete cascade,
  team_id uuid references teams(id) on delete cascade,
  reason text not null,
  funded_by text,                  -- who pays instead of the family: Sierra College, Del Oro boosters, a scholarship fund
  ends_on date,                    -- optional end (end of season); null = until someone ends it
  granted_by uuid,
  granted_at timestamptz not null default now(),
  ended_at timestamptz,
  check ((athlete_id is null) <> (team_id is null))
);
create unique index if not exists coverage_one_athlete on coverage_grants (org_id, athlete_id) where ended_at is null and athlete_id is not null;
create unique index if not exists coverage_one_team on coverage_grants (team_id) where ended_at is null and team_id is not null;
alter table coverage_grants enable row level security;
drop policy if exists coverage_grants_read on coverage_grants;
create policy coverage_grants_read on coverage_grants for select using (has_perm(org_id, 'roster.manage') or (athlete_id is not null and is_guardian(athlete_id)));
grant select on coverage_grants to authenticated;

-- Carry over anything from the short-lived first version.
insert into coverage_grants (org_id, athlete_id, reason, granted_by, granted_at, ended_at)
  select org_id, athlete_id, reason, granted_by, granted_at, ended_at from athlete_coverage on conflict do nothing;
insert into coverage_grants (org_id, team_id, reason)
  select org_id, id, coalesce(covered_note, name) from teams where covered on conflict do nothing;

drop function if exists grant_coverage(uuid, uuid, text);
drop function if exists end_coverage(uuid, uuid);
drop function if exists set_team_covered(uuid, boolean, text);
drop table if exists athlete_coverage;

create or replace function grant_active(g coverage_grants) returns boolean language sql immutable as
$$ select g.ended_at is null and (g.ends_on is null or g.ends_on >= current_date) $$;

-- Is this team covered right now?
create or replace function team_is_covered(p_team uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from coverage_grants g where g.team_id = p_team and grant_active(g)) $$;
grant execute on function team_is_covered(uuid) to authenticated;

-- Is this athlete covered in this program: by their own grant, by the team they are joining, or by a covered team they are on.
create or replace function athlete_is_covered(p_athlete uuid, p_org uuid, p_team uuid default null) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from coverage_grants g where g.org_id = p_org and g.athlete_id = p_athlete and grant_active(g))
      or (p_team is not null and team_is_covered(p_team))
      or exists (select 1 from stints s join coverage_grants g on g.team_id = s.team_id and grant_active(g)
                 where s.athlete_id = p_athlete and s.org_id = p_org and s.ended_on is null)
$$;
grant execute on function athlete_is_covered(uuid, uuid, uuid) to authenticated;

create or replace function signup_gap(p_athlete uuid, p_org uuid, p_team uuid default null) returns text
language plpgsql stable security definer set search_path = public as $$
declare o record;
begin
  select require_membership, age_check_at_registration into o from orgs where id = p_org;
  if o.require_membership and not athlete_is_covered(p_athlete, p_org, p_team)
     and not exists (select 1 from memberships m join plans p on p.id = m.plan_id
                     where m.athlete_id = p_athlete and p.org_id = p_org and m.status in ('active', 'past_due')) then
    return 'Choose and pay for a membership to join this program''s teams and sessions.';
  end if;
  if o.age_check_at_registration and not exists (select 1 from athletes where id = p_athlete and age_verified_at is not null) then
    return 'The athlete''s age has to be verified first. Upload a birth certificate, passport or ID from their profile; a coach will check it.';
  end if;
  return null;
end $$;
grant execute on function signup_gap(uuid, uuid, uuid) to authenticated;

-- Cover one athlete or one team. Exactly one of p_athlete / p_team.
create or replace function grant_coverage(p_org uuid, p_athlete uuid, p_team uuid, p_reason text, p_funded_by text default null, p_ends_on date default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if not has_perm(p_org, 'roster.manage') then raise exception 'You can''t manage this roster'; end if;
  if (p_athlete is null) = (p_team is null) then raise exception 'Cover one athlete or one team'; end if;
  if length(trim(coalesce(p_reason, ''))) < 2 then raise exception 'Add a reason (for example, Sierra College field use)'; end if;
  if p_athlete is not null and not athlete_in_org(p_athlete, p_org) then raise exception 'That athlete is not in this program'; end if;
  if p_team is not null and not exists (select 1 from teams where id = p_team and org_id = p_org) then raise exception 'That team is not in this program'; end if;
  update coverage_grants set ended_at = now()
    where org_id = p_org and ended_at is null and ((p_athlete is not null and athlete_id = p_athlete) or (p_team is not null and team_id = p_team));
  insert into coverage_grants (org_id, athlete_id, team_id, reason, funded_by, ends_on, granted_by)
    values (p_org, p_athlete, p_team, trim(p_reason), nullif(trim(coalesce(p_funded_by, '')), ''), p_ends_on, auth.uid()) returning id into v;
  return v;
end $$;
grant execute on function grant_coverage(uuid, uuid, uuid, text, text, date) to authenticated;

create or replace function end_coverage(p_grant uuid) returns void
language plpgsql security definer set search_path = public as $$
declare g coverage_grants%rowtype;
begin
  select * into g from coverage_grants where id = p_grant;
  if g.id is null or not has_perm(g.org_id, 'roster.manage') then raise exception 'You can''t manage this roster'; end if;
  update coverage_grants set ended_at = now() where id = p_grant and ended_at is null;
end $$;
grant execute on function end_coverage(uuid) to authenticated;

-- Everyone covered right now, and why: one row per athlete.
create or replace function covered_athletes(p_org uuid)
returns table (athlete_id uuid, name text, via text, reason text, funded_by text, ends_on date, grant_id uuid, team text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not has_perm(p_org, 'roster.manage') then raise exception 'You can''t manage this roster'; end if;
  return query
  select a.id, a.first_name || ' ' || a.last_name, 'athlete'::text, g.reason, g.funded_by, g.ends_on, g.id, null::text
    from coverage_grants g join athletes a on a.id = g.athlete_id where g.org_id = p_org and grant_active(g)
  union all
  select a.id, a.first_name || ' ' || a.last_name, 'team'::text, g.reason, g.funded_by, g.ends_on, g.id, t.name
    from coverage_grants g join teams t on t.id = g.team_id
    join stints s on s.team_id = t.id and s.ended_on is null join athletes a on a.id = s.athlete_id
    where g.org_id = p_org and grant_active(g)
  order by 2;
end $$;
grant execute on function covered_athletes(uuid) to authenticated;

create or replace function request_covered_team(p_athlete uuid, p_team uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t teams%rowtype;
begin
  if not is_guardian(p_athlete) then raise exception 'Only a parent or guardian can ask'; end if;
  select * into t from teams where id = p_team;
  if t.id is null or not team_is_covered(p_team) then raise exception 'That team is not open to free membership'; end if;
  if not athlete_in_org(p_athlete, t.org_id) then raise exception 'Connect your athlete to this program first'; end if;
  insert into team_requests (org_id, team_id, athlete_id, requested_by) values (t.org_id, p_team, p_athlete, auth.uid())
    on conflict (team_id, athlete_id) where status = 'pending' do nothing;
end $$;

-- Approving puts the athlete on the covered team; the team's coverage does the rest.
create or replace function decide_team_request(p_request uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r team_requests%rowtype;
begin
  select * into r from team_requests where id = p_request and status = 'pending' for update;
  if r.id is null or not has_perm(r.org_id, 'roster.manage') then raise exception 'You can''t decide this request'; end if;
  if p_approve then perform set_team_member(r.team_id, r.athlete_id, true); end if;
  update team_requests set status = case when p_approve then 'approved' else 'declined' end, decided_at = now(), decided_by = auth.uid() where id = p_request;
end $$;

alter table teams drop column if exists covered;
alter table teams drop column if exists covered_note;
