-- Monthly revenue by plan for the ProLyt revenue page. Platform admins only; counts, no names.
create or replace function admin_plan_revenue()
returns table (program text, plan text, price_cents int, members int, pending int, monthly_cents int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'ProLyt admins only'; end if;
  return query
    with latest as (select distinct on (m.athlete_id, m.plan_id) p.id plan_id, m.status
                    from memberships m join plans p on p.id = m.plan_id order by m.athlete_id, m.plan_id, m.created_at desc)
    select o.name, p.name, p.price_cents,
           count(*) filter (where l.status in ('active', 'past_due'))::int,
           count(*) filter (where l.status = 'pending')::int,
           (count(*) filter (where l.status in ('active', 'past_due')) * p.price_cents)::int
    from plans p join orgs o on o.id = p.org_id left join latest l on l.plan_id = p.id
    where p.active or l.plan_id is not null
    group by o.name, p.id, p.name, p.price_cents
    order by o.name, p.price_cents desc;
end $$;
grant execute on function admin_plan_revenue() to authenticated;
create or replace function admin_revenue() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare out jsonb;
begin
  if not is_platform_admin() then raise exception 'ProLyt admins only'; end if;
  with paid as (select org_id, amount_cents, platform_fee_cents, created_at from payments where status = 'paid'),
  latest as (select distinct on (m.athlete_id, m.plan_id) p.org_id, m.status, p.price_cents
             from memberships m join plans p on p.id = m.plan_id order by m.athlete_id, m.plan_id, m.created_at desc)
  select jsonb_build_object(
    'gmv_all', (select coalesce(sum(amount_cents), 0) from paid),
    'fees_all', (select coalesce(sum(platform_fee_cents), 0) from paid),
    'gmv_month', (select coalesce(sum(amount_cents), 0) from paid where created_at >= date_trunc('month', now())),
    'fees_month', (select coalesce(sum(platform_fee_cents), 0) from paid where created_at >= date_trunc('month', now())),
    'gmv_last', (select coalesce(sum(amount_cents), 0) from paid where created_at >= date_trunc('month', now()) - interval '1 month' and created_at < date_trunc('month', now())),
    'fees_last', (select coalesce(sum(platform_fee_cents), 0) from paid where created_at >= date_trunc('month', now()) - interval '1 month' and created_at < date_trunc('month', now())),
    'season_fees_paid', (select coalesce(sum(amount_cents), 0) from org_licenses where status = 'paid'),
    'season_fees_due', (select coalesce(sum(amount_cents), 0) from org_licenses where status = 'due'),
    'mrr_cents', (select coalesce(sum(price_cents), 0) from latest where status in ('active', 'past_due')),
    'months', (select coalesce(jsonb_agg(jsonb_build_object('month', to_char(mo, 'Mon YYYY'), 'gmv', g, 'fees', f) order by mo), '[]') from (
        select mo, (select coalesce(sum(amount_cents), 0) from paid where created_at >= mo and created_at < mo + interval '1 month') g,
                   (select coalesce(sum(platform_fee_cents), 0) from paid where created_at >= mo and created_at < mo + interval '1 month') f
        from generate_series(date_trunc('month', now()) - interval '5 months', date_trunc('month', now()), interval '1 month') mo) x),
    'programs', (select coalesce(jsonb_agg(jsonb_build_object('name', o.name, 'gmv', g, 'fees', f, 'members', m, 'mrr', r) order by g desc), '[]') from orgs o
        cross join lateral (select coalesce(sum(amount_cents), 0) g, coalesce(sum(platform_fee_cents), 0) f from paid where paid.org_id = o.id) pay
        cross join lateral (select count(*) m, coalesce(sum(price_cents), 0) r from latest where latest.org_id = o.id and status in ('active', 'past_due')) mem)
  ) into out;
  return out;
end $$;
grant execute on function admin_revenue() to authenticated;
