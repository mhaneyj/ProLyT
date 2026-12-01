-- Owner "Registrations" view, plus a T-shirt size for programs whose registration includes a shirt.
alter table orgs add column if not exists shirt_included boolean not null default false;
alter table orgs add column if not exists age_cutoff_on date;
alter table program_athletes add column if not exists shirt_size text check (shirt_size is null or length(shirt_size) <= 16);
update orgs set shirt_included = true, age_cutoff_on = date '2027-01-01' where slug = 'gamefit-loomis';

create or replace function set_shirt_size(p_athlete uuid, p_org uuid, p_size text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_guardian(p_athlete) then raise exception 'Only a parent or guardian can change this'; end if;
  update program_athletes set shirt_size = nullif(btrim(coalesce(p_size, '')), '') where org_id = p_org and athlete_id = p_athlete;
end $$;
grant execute on function set_shirt_size(uuid, uuid, text) to authenticated;

-- Everyone registered with a program: who they are, how old they are on the program's cutoff date, their plan, their team, and why they can't be put on a team yet (for example, no paid membership).
drop function if exists program_registrations(uuid);
create function program_registrations(p_org uuid)
returns table (athlete_id uuid, name text, birth_date date, age_at_cutoff int, grad_year int, pos text, shirt_size text, registered_at timestamptz,
  parent_name text, parent_email text, parent_phone text, plan_name text, plan_status text, team_id uuid, team text, placement_gap text)
language sql stable security definer set search_path = public as $$
  select a.id, a.first_name || ' ' || a.last_name, a.birth_date,
    age_on(a.birth_date, coalesce((select o.age_cutoff_on from orgs o where o.id = p_org), current_date)),
    a.grad_year, a.position, pa.shirt_size, pa.joined_at,
    nullif(pr.full_name, ''), pr.email, mn.guardian_phone, pl.name, m.status::text, st.team_id, t.name, signup_gap(a.id, p_org, null)
  from program_athletes pa
  join athletes a on a.id = pa.athlete_id
  left join lateral (select g.user_id from guardians g where g.athlete_id = a.id order by g.is_primary desc, g.user_id limit 1) g on true
  left join profiles pr on pr.id = g.user_id
  left join medical_notes mn on mn.athlete_id = a.id
  left join lateral (select m2.plan_id, m2.status from memberships m2 join plans p2 on p2.id = m2.plan_id
    where m2.athlete_id = a.id and p2.org_id = p_org order by m2.created_at desc limit 1) m on true
  left join plans pl on pl.id = m.plan_id
  left join lateral (select s.team_id from stints s join teams t2 on t2.id = s.team_id
    where s.athlete_id = a.id and s.org_id = p_org and s.ended_on is null limit 1) st on true
  left join teams t on t.id = st.team_id
  where pa.org_id = p_org and pa.status = 'active' and has_perm(p_org, 'roster.manage')
  order by pa.joined_at desc, a.last_name;
$$;
grant execute on function program_registrations(uuid) to authenticated;
