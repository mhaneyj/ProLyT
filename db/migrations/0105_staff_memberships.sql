-- Staff can put an athlete on a plan without billing (comp / scholarship / correction) or end one. Audited.
-- Staff placements may play up outside a plan's grade band, so the grade gate honours an explicit staff flag.
create or replace function memberships_grade_gate() returns trigger language plpgsql security definer set search_path = public as $$
declare v_msg text;
begin
  if auth.uid() is null or current_setting('prolyt.staff_placement', true) = '1' then return new; end if;
  v_msg := plan_grade_ok(new.plan_id, new.athlete_id);
  if v_msg is not null then raise exception '%', v_msg; end if;
  return new;
end $$;

create or replace function staff_add_membership(p_athlete uuid, p_plan uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_org uuid;
begin
  select pa.org_id into v_org from program_athletes pa join plans p on p.org_id = pa.org_id and p.id = p_plan
    where pa.athlete_id = p_athlete and pa.status = 'active' and has_perm(pa.org_id, 'roster.manage') limit 1;
  if v_org is null then raise exception 'You can''t manage this athlete or plan'; end if;
  if exists (select 1 from memberships where athlete_id = p_athlete and plan_id = p_plan and status in ('pending', 'active', 'past_due')) then
    raise exception 'Already on that plan';
  end if;
  perform set_config('prolyt.staff_placement', '1', true);
  insert into memberships (athlete_id, plan_id, status) values (p_athlete, p_plan, 'active');
  insert into audit_log (actor, action, target, detail) values (auth.uid(), 'staff_add_membership', p_athlete::text, jsonb_build_object('org', v_org, 'plan', p_plan));
end $$;

create or replace function staff_end_membership(p_membership uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m memberships; v_org uuid;
begin
  select * into m from memberships where id = p_membership;
  select p.org_id into v_org from plans p where p.id = m.plan_id;
  if m.id is null or v_org is null or not has_perm(v_org, 'roster.manage') then raise exception 'You can''t manage this membership'; end if;
  if m.stripe_subscription_id is not null and m.status in ('active', 'past_due', 'pending') then
    raise exception 'This one is billed through Stripe. Cancel the subscription in Stripe first, then end it here.';
  end if;
  update memberships set status = 'canceled' where id = p_membership;
  insert into audit_log (actor, action, target, detail) values (auth.uid(), 'staff_end_membership', m.athlete_id::text, jsonb_build_object('org', v_org, 'plan', m.plan_id, 'membership', p_membership));
end $$;
grant execute on function staff_add_membership(uuid, uuid), staff_end_membership(uuid) to authenticated;
