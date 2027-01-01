-- Families got "We miss <athlete>" before Game-Fit Loomis had held a single practice. The comeback message now waits
-- until two weeks after training starts (the start date, or the first group session), and then goes only when there was
-- a real practice in the last 14 days that the athlete didn't come to. The Thursday "sessions left this week" note also waits for the start date. Reminders for booked sessions still go.
create or replace function due_nudges(p_now timestamptz default now())
returns table (kind text, org_id uuid, athlete_id uuid, ref text, detail jsonb)
language sql stable security definer set search_path = public as $$
  with o as (
    select x.id, x.name,
      -- Training has started: the program's start date has passed (or it has no start date).
      coalesce(x.billing_starts_on, date '2000-01-01') <= (p_now at time zone 'America/Los_Angeles')::date started,
      -- "We miss you" also waits two weeks past the first practice (the start date, or the first group session).
      coalesce(coalesce(x.billing_starts_on, (select min(s.starts_at at time zone 'America/Los_Angeles')::date from sessions s
                 where s.org_id = x.id and s.kind = 'group' and s.canceled_at is null)) + 14
               <= (p_now at time zone 'America/Los_Angeles')::date, false) settled
    from orgs x where x.autopilot),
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
  where pt.dow = 1 and pa.status = 'active'
    and (select count(*) from program_athletes q where q.athlete_id = pa.athlete_id and q.status = 'active' and q.org_id < pa.org_id) = 0; -- once per athlete
$$;

