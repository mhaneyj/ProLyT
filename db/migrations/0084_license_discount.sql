-- Season fee: a list price with an optional discount and the reason for it. amount_cents stays what the program pays.
alter table org_licenses add column if not exists list_price_cents int;
alter table org_licenses add column if not exists discount_cents int not null default 0 check (discount_cents >= 0);
alter table org_licenses add column if not exists discount_reason text;
update org_licenses set list_price_cents = amount_cents where list_price_cents is null;
alter table org_licenses drop constraint if exists org_licenses_amount_cents_check;
alter table org_licenses add constraint org_licenses_amount_cents_check check (amount_cents >= 0);

drop function if exists create_org_license(uuid, text, int, date);
create or replace function create_org_license(p_org uuid, p_season text, p_list_cents int, p_discount_cents int, p_reason text, p_expires date) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid; due int;
begin
  if not is_platform_admin() then raise exception 'ProLyt admins only'; end if;
  if p_list_cents is null or p_list_cents <= 0 then raise exception 'Enter the list price'; end if;
  if coalesce(p_discount_cents, 0) < 0 or coalesce(p_discount_cents, 0) > p_list_cents then raise exception 'The discount can''t be more than the list price'; end if;
  if coalesce(p_discount_cents, 0) > 0 and length(trim(coalesce(p_reason, ''))) < 2 then raise exception 'Add a reason for the discount (for example, founding school)'; end if;
  due := p_list_cents - coalesce(p_discount_cents, 0);
  insert into org_licenses (org_id, season, list_price_cents, discount_cents, discount_reason, amount_cents, expires_on, status, paid_at)
    values (p_org, trim(p_season), p_list_cents, coalesce(p_discount_cents, 0), nullif(trim(coalesce(p_reason, '')), ''), due, p_expires,
            case when due = 0 then 'paid' else 'due' end, case when due = 0 then now() end)
    returning id into v;
  return v;
end $$;
grant execute on function create_org_license(uuid, text, int, int, text, date) to authenticated;
