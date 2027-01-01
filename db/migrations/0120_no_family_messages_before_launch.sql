-- No automatic message reaches a family before the program has really started.
-- "Launched" is the first day a coach checked an athlete in at a group practice, and never before the program's
-- billing start date. Until then: no "we miss you", no "sessions left this week", no Monday challenge alerts and no
-- monthly report. "We miss you" waits a further two weeks. Reminders the day before a booked session still go, and the
-- Sunday email and "we missed you" already need a real check-in or an absence marked by a coach.
create or replace function program_launched_on(p_org uuid) returns date
language sql stable security definer set search_path = public as $$
  -- null until the first check-in (greatest() would skip a null, so it's handled explicitly)
  select case when f.d is null then null else greatest(f.d, coalesce(o.billing_starts_on, f.d)) end
  from orgs o cross join lateral (
    select min(s.starts_at at time zone 'America/Los_Angeles')::date d from attendance at join sessions s on s.id = at.session_id
    where s.org_id = p_org and s.kind = 'group' and at.status = 'present') f
  where o.id = p_org;
$$;
revoke execute on function program_launched_on(uuid) from public, anon;

create or replace function due_nudges(p_now timestamptz default now())
returns table (kind text, org_id uuid, athlete_id uuid, ref text, detail jsonb)
language sql stable security definer set search_path = public as $$
  with o as (
    select x.id, x.name, l.d launched,
      l.d is not null and l.d <= (p_now at time zone 'America/Los_Angeles')::date started,
      l.d is not null and l.d + 14 <= (p_now at time zone 'America/Los_Angeles')::date settled
    from orgs x cross join lateral (select program_launched_on(x.id) d) l where x.autopilot),
  pt as (select (p_now at time zone 'America/Los_Angeles') t, week_start(p_now) wk,
    extract(isodow from p_now at time zone 'America/Los_Angeles')::int dow)
  -- Tomorrow's booked sessions.
  select 'reminder', s.org_id, sa.athlete_id, s.id::text,
    jsonb_build_object('title', s.title, 'starts_at', s.starts_at, 'location', s.location, 'first', a.first_name)
  from session_athletes sa join sessions s on s.id = sa.session_id join o on o.id = s.org_id join athletes a on a.id = sa.athlete_id, pt
  where (s.starts_at at time zone 'America/Los_Angeles')::date = pt.t::date + 1
  union all
  -- Paying but not coming.
  select 'comeback', m.org_id, m.athlete_id, ((pt.t::date - date '2024-01-01') / 14)::text,
    jsonb_build_object('first', a.first_name, 'plan', p.name, 'per_week', p.sessions_per_week, 'program', o.name,
      'last', (select max(s.starts_at) from attendance at join sessions s on s.id = at.session_id
               where at.athlete_id = m.athlete_id and s.org_id = m.org_id and at.status = 'present'))
  from (select distinct on (mm.athlete_id, pl.org_id) mm.athlete_id, pl.org_id, mm.plan_id, mm.status, mm.created_at
        from memberships mm join plans pl on pl.id = mm.plan_id order by mm.athlete_id, pl.org_id, mm.created_at desc) m
  join plans p on p.id = m.plan_id join o on o.id = m.org_id join athletes a on a.id = m.athlete_id, pt
  where o.settled and m.status in ('active', 'pending') and m.created_at < p_now - interval '14 days'
    and not exists (select 1 from attendance at join sessions s on s.id = at.session_id
                    where at.athlete_id = m.athlete_id and s.org_id = m.org_id and at.status = 'present' and s.starts_at > p_now - interval '14 days')
    and not exists (select 1 from session_athletes sa join sessions s on s.id = sa.session_id
                    where sa.athlete_id = m.athlete_id and s.org_id = m.org_id and s.starts_at > p_now)
    -- Only when there was actually practice to miss: a group session in the last 14 days since they joined.
    and exists (select 1 from sessions s where s.org_id = m.org_id and s.kind = 'group' and s.canceled_at is null
                and s.starts_at < p_now and s.starts_at > greatest(m.created_at, p_now - interval '14 days'))
  union all
  -- Thursday: sessions left on the plan this week.
  select 'plan_left', pa.org_id, pa.athlete_id, pt.wk::text,
    jsonb_build_object('first', a.first_name, 'plan', pl.plan, 'left', pl.per_week - plan_sessions_booked(pa.athlete_id, pa.org_id, p_now))
  from program_athletes pa join o on o.id = pa.org_id join athletes a on a.id = pa.athlete_id, pt,
    lateral athlete_plan(pa.athlete_id, pa.org_id) pl
  where o.started and pt.dow = 4 and pa.status = 'active' and pl.status in ('active', 'pending') and pl.per_week is not null
    and plan_sessions_booked(pa.athlete_id, pa.org_id, p_now) < pl.per_week
    and exists (select 1 from sessions s where s.org_id = pa.org_id and s.kind = 'group' and coalesce(s.price_cents, 0) = 0
                and s.starts_at > p_now and week_start(s.starts_at) = pt.wk
                and (s.capacity is null or (select count(*) from session_athletes x where x.session_id = s.id) < s.capacity))
  union all
  -- Monday: new challenges.
  select 'challenges', pa.org_id, pa.athlete_id, pt.wk::text, jsonb_build_object('first', a.first_name)
  from program_athletes pa join o on o.id = pa.org_id join athletes a on a.id = pa.athlete_id, pt
  where o.started and pt.dow = 1 and pa.status = 'active'
    and (select count(*) from program_athletes q where q.athlete_id = pa.athlete_id and q.status = 'active' and q.org_id < pa.org_id) = 0; -- once per athlete
$$;

create or replace function due_reports(p_month date) returns table (athlete_id uuid, org_id uuid)
language sql stable security definer set search_path = public as $$
  select distinct on (a.id) a.id, pa.org_id from athletes a join program_athletes pa on pa.athlete_id = a.id and pa.status = 'active'
  join orgs o on o.id = pa.org_id and o.status = 'active' and o.autopilot
    and program_launched_on(o.id) < (p_month + interval '1 month')::date  -- no monthly report before the program's first practice
  where exists (select 1 from attendance at join sessions s on s.id = at.session_id where at.athlete_id = a.id and at.status = 'present'
                and s.starts_at >= p_month::timestamp at time zone 'America/Los_Angeles' and s.starts_at < (p_month + interval '1 month')::timestamp at time zone 'America/Los_Angeles')
     or exists (select 1 from results r where r.athlete_id = a.id and r.source <> 'self_reported'
                and r.recorded_at >= p_month::timestamp at time zone 'America/Los_Angeles' and r.recorded_at < (p_month + interval '1 month')::timestamp at time zone 'America/Los_Angeles')
     or exists (select 1 from training_logs t where t.athlete_id = a.id
                and t.done_at >= p_month::timestamp at time zone 'America/Los_Angeles' and t.done_at < (p_month + interval '1 month')::timestamp at time zone 'America/Los_Angeles')
  order by a.id, pa.org_id;
$$;
