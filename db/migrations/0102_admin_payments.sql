-- Line-by-line payments for the ProLyt revenue page. No athlete names: platform admins see money, not children's records.
create or replace function admin_payments(p_limit int default 300)
returns table (id uuid, created_at timestamptz, program text, item text, amount_cents int, fee_cents int, status text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'ProLyt admins only'; end if;
  return query
    select p.id, p.created_at, o.name, coalesce(pl.name, case when p.session_payment_id is not null then 'Session' else 'Payment' end),
           p.amount_cents, p.platform_fee_cents, p.status
    from payments p join orgs o on o.id = p.org_id
    left join memberships m on m.id = p.membership_id left join plans pl on pl.id = m.plan_id
    order by p.created_at desc limit least(greatest(coalesce(p_limit, 300), 1), 1000);
end $$;
grant execute on function admin_payments(int) to authenticated;
