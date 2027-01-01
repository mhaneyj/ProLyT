-- "Email all families" shows each athlete's plan, so the owner can send one email to some plans and another to the
-- rest (for example, a free camp offer only for Development, Elite and high school).
drop function if exists email_audience(uuid);
create or replace function email_audience(p_org uuid)
returns table (athlete_id uuid, first_name text, last_name text, grad_year int, plan text, emails text[])
language sql stable security definer set search_path = public as $$
  select a.id, a.first_name, a.last_name, a.grad_year, pl.plan,
    coalesce((select array_agg(distinct lower(u.email)) from auth.users u
              where u.email is not null and (u.id in (select g.user_id from guardians g where g.athlete_id = a.id)
                 or (u.id = a.user_id and a.birth_date <= current_date - interval '18 years'))), '{}')
  from program_athletes pa join athletes a on a.id = pa.athlete_id
  left join lateral (select * from athlete_plan(a.id, p_org)) pl on true
  where pa.org_id = p_org and pa.status = 'active' and has_perm(p_org, 'billing.manage')
  order by a.last_name, a.first_name;
$$;
grant execute on function email_audience(uuid) to authenticated;
