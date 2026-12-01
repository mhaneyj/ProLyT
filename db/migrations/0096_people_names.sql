-- Names and context for People and Rosters. Parents who never filled in a profile name still signed with their full name at
-- registration, so fall back to that. Internal helper: not granted to anyone.
create or replace function user_signed_name(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select nullif(btrim(c.signer_name), '') from consents c
  where c.guardian_user_id = p_user and coalesce(btrim(c.signer_name), '') <> ''
  order by c.signer_name limit 1;
$$;
revoke all on function user_signed_name(uuid) from public, anon, authenticated;

-- A profile name that is blank or just the email address is not a name: use the one they signed with.
create or replace function best_name(p_user uuid, p_full text) returns text
language sql stable security definer set search_path = public as $$
  select case when coalesce(btrim(p_full), '') = '' or position('@' in p_full) > 0
              then coalesce(user_signed_name(p_user), nullif(btrim(p_full), '')) else p_full end;
$$;
revoke all on function best_name(uuid, text) from public, anon, authenticated;

drop function if exists admin_people(text, int);
create function admin_people(p_search text, p_limit int default 50)
returns table (user_id uuid, email text, full_name text, created_at timestamptz, disabled boolean, is_admin boolean, memberships jsonb, kids int,
  last_sign_in timestamptz, kid_list jsonb)
language plpgsql stable security definer set search_path = public, auth as $$
#variable_conflict use_column
begin
  if not is_platform_admin() then raise exception 'ProLyt admins only'; end if;
  return query
  select u.id, u.email, best_name(u.id, p.full_name), u.created_at, u.disabled_at is not null,
    exists (select 1 from platform_admins a where a.user_id = u.id),
    coalesce((select jsonb_agg(jsonb_build_object('org_id', m.org_id, 'org', o.name, 'role', m.role,
                'permissions', coalesce(m.permissions, role_default_perms(m.role)), 'custom', m.permissions is not null) order by o.name, m.role)
              from org_members m join orgs o on o.id = m.org_id where m.user_id = u.id), '[]'),
    (select count(*)::int from guardians g where g.user_id = u.id),
    (select max(s.created_at) from auth.sessions s where s.user_id = u.id),
    coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.first_name || ' ' || a.last_name,
                'status', (select m2.status::text from memberships m2 where m2.athlete_id = a.id order by m2.created_at desc limit 1)) order by a.birth_date)
              from guardians g join athletes a on a.id = g.athlete_id where g.user_id = u.id), '[]')
  from auth.users u left join profiles p on p.id = u.id
  where p_search is null or p_search = '' or u.email ilike '%' || p_search || '%' or p.full_name ilike '%' || p_search || '%'
     or best_name(u.id, p.full_name) ilike '%' || p_search || '%'
  order by u.created_at desc limit least(p_limit, 200);
end $$;
grant execute on function admin_people(text, int) to authenticated;

create or replace function athlete_parents(p_athlete uuid)
returns table (user_id uuid, name text, email text, phone text)
language sql stable security definer set search_path = public as $$
  select g.user_id, best_name(g.user_id, pr.full_name), pr.email, (select mn.guardian_phone from medical_notes mn where mn.athlete_id = p_athlete)
  from guardians g join profiles pr on pr.id = g.user_id
  where g.athlete_id = p_athlete
    and (is_platform_admin() or exists (select 1 from program_athletes pa where pa.athlete_id = p_athlete and pa.status = 'active' and has_perm(pa.org_id, 'roster.manage')))
  order by g.is_primary desc, pr.full_name;
$$;
grant execute on function athlete_parents(uuid) to authenticated;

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
    where m2.athlete_id = a.id and p2.org_id = p_org order by m2.created_at desc limit 1) m on true
  left join plans pl on pl.id = m.plan_id
  left join lateral (select s.team_id from stints s join teams t2 on t2.id = s.team_id
    where s.athlete_id = a.id and s.org_id = p_org and s.ended_on is null limit 1) st on true
  left join teams t on t.id = st.team_id
  where pa.org_id = p_org and pa.status = 'active' and has_perm(p_org, 'roster.manage')
  order by pa.joined_at desc, a.last_name;
$$;
grant execute on function program_registrations(uuid) to authenticated;
