-- Program staff (who can manage the roster) and ProLyt admins can see an athlete's parents/guardians and contact details.
create or replace function athlete_parents(p_athlete uuid)
returns table (user_id uuid, name text, email text, phone text)
language sql stable security definer set search_path = public as $$
  select g.user_id, nullif(pr.full_name, ''), pr.email, (select mn.guardian_phone from medical_notes mn where mn.athlete_id = p_athlete)
  from guardians g join profiles pr on pr.id = g.user_id
  where g.athlete_id = p_athlete
    and (is_platform_admin() or exists (select 1 from program_athletes pa where pa.athlete_id = p_athlete and pa.status = 'active' and has_perm(pa.org_id, 'roster.manage')))
  order by g.is_primary desc, pr.full_name;
$$;
grant execute on function athlete_parents(uuid) to authenticated;

-- ProLyt admin: the athletes a person is a parent of, with their programs and plan status.
create or replace function admin_person_kids(p_user uuid)
returns table (athlete_id uuid, name text, birth_date date, programs text, plan_status text)
language sql stable security definer set search_path = public as $$
  select a.id, a.first_name || ' ' || a.last_name, a.birth_date,
    (select string_agg(o.name, ', ' order by o.name) from program_athletes pa join orgs o on o.id = pa.org_id where pa.athlete_id = a.id and pa.status = 'active'),
    (select m.status::text from memberships m where m.athlete_id = a.id order by m.created_at desc limit 1)
  from guardians g join athletes a on a.id = g.athlete_id
  where g.user_id = p_user and is_platform_admin()
  order by a.birth_date;
$$;
grant execute on function admin_person_kids(uuid) to authenticated;
