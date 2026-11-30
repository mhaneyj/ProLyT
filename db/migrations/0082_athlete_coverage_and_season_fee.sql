-- Coverage is per athlete: a coach or owner picks which athletes train free (field-use partner, scholarship, school team).
-- A covered team now only means "families may ask to join it"; approving a request grants that one athlete coverage.
create table if not exists athlete_coverage (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  athlete_id uuid not null references athletes(id) on delete cascade,
  reason text not null,
  granted_by uuid,
  granted_at timestamptz not null default now(),
  ended_at timestamptz
);
create unique index if not exists athlete_coverage_active on athlete_coverage (org_id, athlete_id) where ended_at is null;
alter table athlete_coverage enable row level security;
drop policy if exists athlete_coverage_read on athlete_coverage;
create policy athlete_coverage_read on athlete_coverage for select using (is_guardian(athlete_id) or has_perm(org_id, 'roster.manage'));
grant select on athlete_coverage to authenticated;

create or replace function grant_coverage(p_athlete uuid, p_org uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_perm(p_org, 'roster.manage') then raise exception 'You can''t manage this roster'; end if;
  if not athlete_in_org(p_athlete, p_org) then raise exception 'That athlete is not in this program'; end if;
  if length(trim(coalesce(p_reason, ''))) < 2 then raise exception 'Add a reason (for example, Sierra College field use)'; end if;
  insert into athlete_coverage (org_id, athlete_id, reason, granted_by) values (p_org, p_athlete, trim(p_reason), auth.uid())
    on conflict (org_id, athlete_id) where ended_at is null do update set reason = excluded.reason;
end $$;
grant execute on function grant_coverage(uuid, uuid, text) to authenticated;

create or replace function end_coverage(p_athlete uuid, p_org uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_perm(p_org, 'roster.manage') then raise exception 'You can''t manage this roster'; end if;
  update athlete_coverage set ended_at = now() where org_id = p_org and athlete_id = p_athlete and ended_at is null;
end $$;
grant execute on function end_coverage(uuid, uuid) to authenticated;

create or replace function signup_gap(p_athlete uuid, p_org uuid, p_team uuid default null) returns text
language plpgsql stable security definer set search_path = public as $$
declare o record;
begin
  select require_membership, age_check_at_registration into o from orgs where id = p_org;
  if o.require_membership
     and not exists (select 1 from athlete_coverage c where c.athlete_id = p_athlete and c.org_id = p_org and c.ended_at is null)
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

-- Approving a request covers that athlete (with the team's note as the reason), then places them on the team.
create or replace function decide_team_request(p_request uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r team_requests%rowtype; t teams%rowtype;
begin
  select * into r from team_requests where id = p_request and status = 'pending' for update;
  if r.id is null or not has_perm(r.org_id, 'roster.manage') then raise exception 'You can''t decide this request'; end if;
  if p_approve then
    select * into t from teams where id = r.team_id;
    -- the age check inside set_team_member must pass before coverage is recorded, so a failure leaves nothing behind
    insert into athlete_coverage (org_id, athlete_id, reason, granted_by)
      values (r.org_id, r.athlete_id, coalesce(t.covered_note, t.name), auth.uid())
      on conflict (org_id, athlete_id) where ended_at is null do nothing;
    perform set_team_member(r.team_id, r.athlete_id, true);
  end if;
  update team_requests set status = case when p_approve then 'approved' else 'declined' end, decided_at = now(), decided_by = auth.uid() where id = p_request;
end $$;

-- Season fee: a school or club program (Del Oro football, for example) pays ProLyt one time for the season; its athletes pay nothing.
create table if not exists org_licenses (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  season text not null,
  amount_cents int not null check (amount_cents > 0),
  status text not null default 'due' check (status in ('due', 'paid', 'void')),
  expires_on date,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  stripe_checkout_id text
);
alter table org_licenses enable row level security;
drop policy if exists org_licenses_read on org_licenses;
create policy org_licenses_read on org_licenses for select using (is_platform_admin() or has_perm(org_id, 'billing.manage'));
grant select on org_licenses to authenticated;

create or replace function create_org_license(p_org uuid, p_season text, p_amount_cents int, p_expires date) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if not is_platform_admin() then raise exception 'ProLyt admins only'; end if;
  insert into org_licenses (org_id, season, amount_cents, expires_on) values (p_org, trim(p_season), p_amount_cents, p_expires) returning id into v;
  return v;
end $$;
grant execute on function create_org_license(uuid, text, int, date) to authenticated;

create or replace function void_org_license(p_license uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'ProLyt admins only'; end if;
  update org_licenses set status = 'void' where id = p_license and status = 'due';
end $$;
grant execute on function void_org_license(uuid) to authenticated;

-- Server only: Stripe confirmed the payment.
create or replace function complete_org_license(p_license uuid, p_checkout text) returns boolean
language plpgsql security definer set search_path = public as $$
declare l org_licenses%rowtype;
begin
  select * into l from org_licenses where id = p_license for update;
  if l.id is null or l.status = 'paid' then return false; end if;
  update org_licenses set status = 'paid', paid_at = now(), stripe_checkout_id = p_checkout where id = p_license;
  return true;
end $$;
revoke execute on function complete_org_license(uuid, text) from public, anon, authenticated;
