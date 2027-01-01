-- "We miss you" no longer goes to families who simply haven't booked. The only follow-up about missing practice is
-- "We missed <athlete> at <session>": the day after a session the athlete was booked for, when the coach took
-- attendance there (checked at least one athlete in) and this athlete wasn't checked in. Kids marked out ahead of time
-- aren't booked any more, and excused kids are skipped. Sessions called off for lightning are skipped.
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

create or replace function missed_nudges(p_now timestamptz default now())
returns table (kind text, org_id uuid, athlete_id uuid, ref text, detail jsonb)
language sql stable security definer set search_path = public as $$
  select 'missed', s.org_id, sa.athlete_id, s.id::text,
    jsonb_build_object('title', s.title, 'starts_at', s.starts_at, 'first', a.first_name)
  from session_athletes sa join sessions s on s.id = sa.session_id join orgs o on o.id = s.org_id and o.autopilot
    join athletes a on a.id = sa.athlete_id
  where (s.starts_at at time zone 'America/Los_Angeles')::date = ((p_now at time zone 'America/Los_Angeles')::date - 1)
    and s.canceled_at is null
    and exists (select 1 from attendance x where x.session_id = s.id and x.status = 'present')
    and not exists (select 1 from attendance x where x.session_id = s.id and x.athlete_id = sa.athlete_id and x.status in ('present', 'excused'));
$$;
