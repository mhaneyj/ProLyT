-- Game-Fit Loomis winter schedule, so families can book their days:
--   Wednesdays 3:30-4:30 PM, Coach Lem's class at Bayside Church: January 6 through March 31.
--   Tuesdays and Thursdays 5:00-7:00 PM at the Sierra College football field: January 12 through March 31.
-- Wednesdays count as the program's class plan (Lem's class), so class-only families are covered, and those families
-- are booked into every Wednesday automatically (they're enrolled in that class). Everyone on a training plan books
-- the days they want. A session already posted at the same start time is left alone, so nothing is doubled.
do $$
declare o uuid; lem uuid; d date; t timestamptz;
begin
  select id into o from orgs where slug = 'gamefit-loomis';
  if o is null then return; end if;
  select id into lem from plans where org_id = o and class_only and active order by created_at limit 1;

  for d in select generate_series(date '2027-01-06', date '2027-03-31', interval '7 days')::date loop
    t := (d + time '15:30') at time zone 'America/Los_Angeles';
    if not exists (select 1 from sessions where org_id = o and kind = 'group' and starts_at = t) then
      insert into sessions (org_id, kind, program, title, starts_at, ends_at, location, plan_id)
      values (o, 'group', 'training', 'Coach Lem''s class', t, t + interval '1 hour', 'Bayside Church, Granite Bay', lem);
    end if;
  end loop;

  for d in select x::date from generate_series(date '2027-01-12', date '2027-03-31', interval '1 day') x
           where extract(isodow from x) in (2, 4) loop
    t := (d + time '17:00') at time zone 'America/Los_Angeles';
    if not exists (select 1 from sessions where org_id = o and kind = 'group' and starts_at = t) then
      insert into sessions (org_id, kind, program, title, starts_at, ends_at, location)
      values (o, 'group', 'training', 'Team training', t, t + interval '2 hours', 'Sierra College football field');
    end if;
  end loop;

  -- Lem's class families: booked into every upcoming Wednesday class.
  if lem is not null then
    insert into session_athletes (session_id, athlete_id)
    select s.id, m.athlete_id from sessions s
    join memberships m on m.plan_id = lem and m.status = 'active'
    join program_athletes pa on pa.athlete_id = m.athlete_id and pa.org_id = o and pa.status = 'active'
    where s.org_id = o and s.plan_id = lem and s.starts_at > now()
    on conflict do nothing;
  end if;
end $$;
