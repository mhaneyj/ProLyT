-- Owners can change a posted session (date and time, length, place, name, price, spots), and the monthly camp is posted.

-- Change one session, or this and every later session of the same series (same name, weekday and time, same program).
-- Returns the sessions changed. Only the owner (or whoever manages all sessions) can do it, and never for a session
-- that already started.
create or replace function update_session(p_session uuid, p_starts timestamptz, p_minutes int, p_location text, p_title text,
  p_price_cents int, p_capacity int, p_following boolean default false)
returns setof uuid language plpgsql security definer set search_path = public as $$
declare s sessions%rowtype; shift interval; booked int;
begin
  select * into s from sessions where id = p_session;
  if not found or not has_perm(s.org_id, 'sessions.manage_all') then raise exception 'Only the program owner can change a session'; end if;
  if s.starts_at <= now() then raise exception 'This session already started'; end if;
  if s.canceled_at is not null then raise exception 'This session was called off'; end if;
  if p_starts <= now() then raise exception 'Pick a time that hasn''t passed'; end if;
  if p_minutes is null or p_minutes < 15 or p_minutes > 600 then raise exception 'Length must be 15 minutes to 10 hours'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Give the session a name'; end if;
  if p_price_cents is not null and (p_price_cents < 0 or p_price_cents > 100000) then raise exception 'Price must be $0 to $1,000'; end if;
  if p_capacity is not null and p_capacity < 1 then raise exception 'Spots must be at least 1'; end if;
  select count(*) into booked from session_athletes where session_id = p_session;
  if p_capacity is not null and p_capacity < booked then raise exception 'Already % booked. Spots can''t go below that.', booked; end if;
  shift := p_starts - s.starts_at;
  return query
  update sessions x set starts_at = x.starts_at + shift, ends_at = x.starts_at + shift + make_interval(mins => p_minutes),
      location = nullif(trim(p_location), ''), title = trim(p_title), price_cents = nullif(p_price_cents, 0),
      capacity = case when x.id = s.id then p_capacity else coalesce(p_capacity, x.capacity) end
  where x.org_id = s.org_id and x.canceled_at is null and (x.id = s.id or (p_following and x.starts_at > s.starts_at
    and x.title = s.title and x.kind = s.kind and x.program = s.program
    and extract(isodow from x.starts_at at time zone 'America/Los_Angeles') = extract(isodow from s.starts_at at time zone 'America/Los_Angeles')
    and (x.starts_at at time zone 'America/Los_Angeles')::time = (s.starts_at at time zone 'America/Los_Angeles')::time))
  returning x.id;
end $$;
grant execute on function update_session(uuid, timestamptz, int, text, text, int, int, boolean) to authenticated;

-- Monthly camp, last Sunday of each month January through June, 3:00-5:00 PM at Sierra College.
-- January 31 is free (January's training started a week late). February on: $50, free for Elite (the camp is included
-- in the Elite plan). Lem's class-only families can't book camps. The owner can change the time, place or price of one
-- camp or all the ones after it.
do $$
declare o uuid; elite uuid; d date; t timestamptz;
begin
  select id into o from orgs where slug = 'gamefit-loomis';
  if o is null then return; end if;
  select id into elite from plans where org_id = o and not class_only and name ilike '%elite%' order by created_at limit 1;
  foreach d in array array[date '2027-01-31', date '2027-02-28', date '2027-03-28', date '2027-04-25', date '2027-05-30', date '2027-06-27'] loop
    t := (d + time '15:00') at time zone 'America/Los_Angeles';
    if exists (select 1 from sessions where org_id = o and kind = 'camp' and (starts_at at time zone 'America/Los_Angeles')::date = d) then continue; end if;
    insert into sessions (org_id, kind, program, title, starts_at, ends_at, location, price_cents, plan_id)
    values (o, 'camp', 'camp', 'Game-Fit Loomis Camp', t, t + interval '2 hours', 'Sierra College football field',
            case when d = date '2027-01-31' then null else 5000 end,
            case when d = date '2027-01-31' then null else elite end);
  end loop;
end $$;
