-- Optional monthly discount for each additional athlete in a family (a family's first paying athlete pays full price).
alter table orgs add column if not exists sibling_discount_cents integer check (sibling_discount_cents is null or sibling_discount_cents between 0 and 100000);

create or replace function set_sibling_discount(p_org uuid, p_cents integer) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_org_role(p_org, array['owner']::member_role[]) then raise exception 'Only the program owner can change this'; end if;
  if p_cents is not null and (p_cents < 0 or p_cents > 100000) then raise exception 'Keep the sibling discount between $0 and $1,000 a month'; end if;
  update orgs set sibling_discount_cents = nullif(p_cents, 0) where id = p_org;
  insert into audit_log (actor, action, target, detail) values (auth.uid(), 'set_sibling_discount', p_org::text, jsonb_build_object('cents', coalesce(p_cents, 0)));
end $$;
grant execute on function set_sibling_discount(uuid, integer) to authenticated;

-- Game-Fit Loomis: $75 registration, $10 a month off each additional child.
update orgs set registration_fee_cents = 7500, sibling_discount_cents = 1000 where slug = 'gamefit-loomis';
