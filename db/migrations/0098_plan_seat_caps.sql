-- A plan can have a limited number of seats, optionally shared with other plans in the same group (Lem's class and Elite + Lem share 38).
alter table plans add column if not exists seat_cap int check (seat_cap is null or seat_cap > 0);
alter table plans add column if not exists seat_group text check (seat_group is null or length(seat_group) <= 40);

create or replace function plan_seats_taken(p_plan uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from memberships m join plans q on q.id = m.plan_id, plans p
  where p.id = p_plan and m.status in ('active', 'pending', 'past_due')
    and (q.id = p.id or (p.seat_group is not null and q.org_id = p.org_id and q.seat_group = p.seat_group));
$$;
create or replace function plan_full(p_plan uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select p.seat_cap is not null and plan_seats_taken(p.id) >= p.seat_cap from plans p where p.id = p_plan), false);
$$;
grant execute on function plan_seats_taken(uuid), plan_full(uuid) to authenticated;

-- Families can't take a seat on a full plan. Coaches and server jobs (no signed-in user) can.
create or replace function memberships_grade_gate() returns trigger language plpgsql security definer set search_path = public as $$
declare v_msg text;
begin
  if auth.uid() is null then return new; end if;
  v_msg := plan_grade_ok(new.plan_id, new.athlete_id);
  if v_msg is not null then raise exception '%', v_msg; end if;
  if plan_full(new.plan_id) then raise exception 'That plan is full. Pick another, or ask the program to add you to the waitlist.'; end if;
  return new;
end $$;
