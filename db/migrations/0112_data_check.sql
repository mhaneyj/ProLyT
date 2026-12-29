-- Data check for ProLyt staff: counts of records that need a person to look at them. Read-only and counts only, no children's names.
create or replace function admin_data_check() returns table (key text, level text, label text, n int, fix text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'ProLyt admins only'; end if;
  return query
  with roster as (
    select distinct pa.org_id, a.id, lower(btrim(a.first_name)) || '|' || lower(btrim(a.last_name)) || '|' || a.birth_date::text k,
      a.birth_date, a.grad_year, a.age_verified_at, age_on(a.birth_date) age
    from program_athletes pa join orgs o on o.id = pa.org_id and o.status = 'active' join athletes a on a.id = pa.athlete_id where pa.status = 'active'),
  live as (
    select m.athlete_id, p.org_id, p.class_only, m.stripe_subscription_id sub, m.status::text st, m.created_at
    from memberships m join plans p on p.id = m.plan_id where m.status in ('active', 'past_due', 'pending')),
  billed as (select l.athlete_id, l.org_id, l.class_only from live l where l.sub is not null and l.st in ('active', 'past_due')),
  parents as (select distinct g.user_id from guardians g join roster r on r.id = g.athlete_id)
  select * from (values
    ('double_billed', 'urgent', 'Children who may be billed twice',
      (select count(*)::int from (select r.org_id, r.k, b.class_only from roster r join billed b on b.athlete_id = r.id and b.org_id = r.org_id
        group by 1, 2, 3 having count(*) > 1) x), 'Two live Stripe plans of the same kind for the same child. Cancel one in Stripe, and refund if it was charged.'),
    ('past_due', 'urgent', 'Plans with a failed payment', (select count(*)::int from live l where l.st = 'past_due'), 'Ask the family to update their card.'),
    ('docs_expiring', 'urgent', 'Age documents waiting 20 days or more',
      (select count(*)::int from age_verifications v where v.status = 'pending' and v.submitted_at < now() - interval '20 days'), 'Review them in Age checks. At 30 days they are deleted and the family has to upload again.'),
    ('duplicates', 'fix', 'Children entered more than once',
      (select count(*)::int from (select r.org_id, r.k from roster r group by 1, 2 having count(*) > 1) x), 'The program owner removes the extra copy under Registrations, Duplicates.'),
    ('over_cap', 'fix', 'Classes over their seat limit',
      (select count(*)::int from plans p where p.active and p.seat_cap is not null and plan_seats_taken(p.id) > p.seat_cap), 'Raise the limit or move a family.'),
    ('no_parent', 'fix', 'Athletes under 18 with no parent account',
      (select count(*)::int from (select distinct r.id from roster r where r.age < 18 and not exists (select 1 from guardians g where g.athlete_id = r.id)) x), 'Send the parent invite again from the athlete''s profile.'),
    ('not_verified', 'fix', 'Paying athletes without a verified age',
      (select count(*)::int from (select distinct r.id from roster r join live l on l.athlete_id = r.id and l.st = 'active' where r.age_verified_at is null) x), 'They can''t join a team or book until this is done.'),
    ('grade_mismatch', 'fix', 'Birth year and graduation year that don''t fit',
      (select count(*)::int from (select distinct r.id from roster r where r.grad_year is not null and r.grad_year - extract(year from r.birth_date) not between 16 and 20) x), 'One of the two is probably a typo. Check with the family.'),
    ('no_grad_year', 'tidy', 'Athletes with no graduation year', (select count(*)::int from (select distinct r.id from roster r where r.grad_year is null) x), 'Needed for grade-limited plans and rankings.'),
    ('no_name', 'tidy', 'Parents with no real name',
      (select count(*)::int from parents x join profiles p on p.id = x.user_id where coalesce(btrim(p.full_name), '') = '' or position('@' in p.full_name) > 0), 'Ask them to add it under Account.'),
    ('no_phone', 'tidy', 'Parents with no phone number',
      (select count(*)::int from parents x join profiles p on p.id = x.user_id where coalesce(btrim(p.phone), '') = ''), 'Coaches need it on practice day.'),
    ('unpaid', 'tidy', 'Plans picked but unpaid for two weeks',
      (select count(*)::int from live l where l.st = 'pending' and l.created_at < now() - interval '14 days'), 'They still hold a seat in limited classes. Follow up or end the plan.'),
    ('not_on_stripe', 'tidy', 'Active plans with no Stripe billing', (select count(*)::int from live l where l.st = 'active' and l.sub is null), 'Fine for scholarships and staff placements. Anyone else isn''t being charged.')
  ) v(key, level, label, n, fix);
end $$;
revoke all on function admin_data_check() from public, anon;
grant execute on function admin_data_check() to authenticated;

-- Lookups by athlete that had no index: they slow profile pages and every removal as the roster grows.
create index if not exists consents_athlete_idx on consents (athlete_id);
create index if not exists consents_guardian_idx on consents (guardian_user_id);
create index if not exists film_athlete_idx on film (athlete_id);
create index if not exists clips_film_idx on clips (film_id);
create index if not exists results_session_idx on results (session_id);
create index if not exists athlete_goals_athlete_idx on athlete_goals (athlete_id);
create index if not exists athlete_links_athlete_idx on athlete_links (athlete_id);
create index if not exists event_roster_athlete_idx on event_roster (athlete_id);
create index if not exists event_card_orders_athlete_idx on event_card_orders (athlete_id);
create index if not exists card_orders_athlete_idx on card_orders (athlete_id);
create index if not exists coverage_grants_athlete_idx on coverage_grants (athlete_id);
create index if not exists nudges_athlete_idx on nudges (athlete_id);
create index if not exists profile_shares_athlete_idx on profile_shares (athlete_id);
create index if not exists pack_uses_athlete_idx on pack_uses (athlete_id);
