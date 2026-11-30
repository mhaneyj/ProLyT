-- Age check at registration. A parent uploads a birth certificate, passport or ID while registering; the program's staff
-- (not only event hosts) review it. The document is deleted the moment it is decided, exactly as for events.
alter table orgs add column if not exists age_check_at_registration boolean not null default false;
update orgs set age_check_at_registration = true where slug = 'gamefit-loomis';

-- Staff of a program the athlete is in may review that athlete's submission (roster managers and owners).
create or replace function can_review_age(p_verification uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select is_platform_admin()
    or exists (select 1 from age_verifications v join event_roster r on r.athlete_id = v.athlete_id where v.id = p_verification and is_event_host(r.event_id))
    or exists (select 1 from age_verifications v join program_athletes pa on pa.athlete_id = v.athlete_id and pa.status = 'active'
               where v.id = p_verification and has_perm(pa.org_id, 'roster.manage'));
$$;

-- The program's review queue: pending submissions for its active athletes.
create or replace function program_age_queue(p_org uuid)
returns table (id uuid, athlete_id uuid, name text, purpose text, doc_kind text, submitted_at timestamptz, profile_birth date, profile_grad int, team text, division text, has_doc boolean)
language sql stable security definer set search_path = public as $$
  select v.id, a.id, a.first_name || ' ' || a.last_name, v.purpose, v.doc_kind, v.submitted_at, a.birth_date, a.grad_year,
    null::text, null::text, v.doc_data is not null
  from age_verifications v join athletes a on a.id = v.athlete_id
  join program_athletes pa on pa.athlete_id = a.id and pa.org_id = p_org and pa.status = 'active'
  where v.status = 'pending' and has_perm(p_org, 'roster.manage')
  order by v.submitted_at;
$$;
grant execute on function program_age_queue(uuid) to authenticated;
