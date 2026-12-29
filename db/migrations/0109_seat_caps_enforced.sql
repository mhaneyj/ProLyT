-- Seat limits enforced again. 0105 replaced this check to let staff place athletes and left out the "plan is full" rule from 0098,
-- so a family with an old page open could take a seat past the limit. This has both rules. Athletes already on a plan are untouched.
create or replace function memberships_grade_gate() returns trigger language plpgsql security definer set search_path = public as $$
declare v_msg text; v_pool text;
begin
  -- Coaches placing an athlete, and server jobs (no signed-in user), may go past the grade band and the limit.
  if auth.uid() is null or current_setting('prolyt.staff_placement', true) = '1' then return new; end if;
  v_msg := plan_grade_ok(new.plan_id, new.athlete_id);
  if v_msg is not null then raise exception '%', v_msg; end if;
  -- Two families going for the last seat take turns, so only one gets it.
  select case when p.seat_group is null then p.id::text else p.org_id::text || ':' || p.seat_group end into v_pool
    from plans p where p.id = new.plan_id and p.seat_cap is not null;
  if v_pool is not null then
    perform pg_advisory_xact_lock(hashtextextended('plan_seats:' || v_pool, 0));
    if plan_full(new.plan_id) then raise exception 'That plan is full. Pick another, or ask the program to add you to the waitlist.'; end if;
  end if;
  return new;
end $$;
