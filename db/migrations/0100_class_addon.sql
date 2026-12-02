-- Lem's class can be added to a paid athlete: a family can hold one tiered plan and one class-only plan at the same time.
-- The athlete's main plan (what limits their weekly sessions) is always the tiered one when they have both.
create or replace function athlete_plan(p_athlete uuid, p_org uuid)
returns table (plan_id uuid, plan text, per_week int, status membership_status)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.sessions_per_week, m.status
  from memberships m join plans p on p.id = m.plan_id
  where m.athlete_id = p_athlete and p.org_id = p_org and m.status in ('active', 'pending', 'past_due')
  order by p.class_only, m.created_at desc limit 1;
$$;

create or replace function choose_plan(p_athlete uuid, p_plan uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_id uuid; v_class boolean; v_group text;
begin
  if not is_guardian(p_athlete) then raise exception 'Only a parent or guardian can choose a package'; end if;
  select org_id, class_only, seat_group into v_org, v_class, v_group from plans where id = p_plan and active;
  if v_org is null then raise exception 'Unknown plan'; end if;
  if not athlete_in_org(p_athlete, v_org) then raise exception 'Connect this program first'; end if;
  -- One paid tiered plan and one paid class-only plan can sit side by side; two of the same kind cannot.
  if exists (select 1 from memberships m join plans p on p.id = m.plan_id
             where m.athlete_id = p_athlete and p.org_id = v_org and m.status in ('active', 'past_due') and p.class_only = v_class) then
    raise exception 'This athlete already has a package with this program';
  end if;
  if v_group is not null and exists (select 1 from memberships m join plans p on p.id = m.plan_id
             where m.athlete_id = p_athlete and p.org_id = v_org and m.status in ('active', 'past_due') and p.seat_group = v_group) then
    raise exception 'This athlete is already in that class';
  end if;
  -- replace any unpaid pick of the same kind for the same program
  delete from memberships m using plans p
  where p.id = m.plan_id and m.athlete_id = p_athlete and p.org_id = v_org and m.status = 'pending' and p.class_only = v_class;
  insert into memberships (athlete_id, plan_id) values (p_athlete, p_plan) returning id into v_id;
  insert into audit_log (actor, action, target) values (auth.uid(), 'choose_plan', v_id::text);
  return v_id;
end $$;
grant execute on function choose_plan(uuid, uuid) to authenticated;

create or replace function program_registrations(p_org uuid)
returns table (athlete_id uuid, name text, birth_date date, age_at_cutoff int, grad_year int, pos text, shirt_size text, registered_at timestamptz,
  parent_name text, parent_email text, parent_phone text, plan_name text, plan_status text, team_id uuid, team text, placement_gap text)
language sql stable security definer set search_path = public as $$
  select a.id, a.first_name || ' ' || a.last_name, a.birth_date,
    age_on(a.birth_date, coalesce((select o.age_cutoff_on from orgs o where o.id = p_org), current_date)),
    a.grad_year, a.position, pa.shirt_size, pa.joined_at,
    best_name(g.user_id, pr.full_name), pr.email, mn.guardian_phone, pl.name, m.status::text, st.team_id, t.name, signup_gap(a.id, p_org, null)
  from program_athletes pa
  join athletes a on a.id = pa.athlete_id
  left join lateral (select g.user_id from guardians g where g.athlete_id = a.id order by g.is_primary desc, g.user_id limit 1) g on true
  left join profiles pr on pr.id = g.user_id
  left join medical_notes mn on mn.athlete_id = a.id
  left join lateral (select m2.plan_id, m2.status from memberships m2 join plans p2 on p2.id = m2.plan_id
    where m2.athlete_id = a.id and p2.org_id = p_org order by p2.class_only, m2.created_at desc limit 1) m on true
  left join plans pl on pl.id = m.plan_id
  left join lateral (select s.team_id from stints s join teams t2 on t2.id = s.team_id
    where s.athlete_id = a.id and s.org_id = p_org and s.ended_on is null limit 1) st on true
  left join teams t on t.id = st.team_id
  where pa.org_id = p_org and pa.status = 'active' and has_perm(p_org, 'roster.manage')
  order by pa.joined_at desc, a.last_name;
$$;
