-- A one-time registration fee a program charges with a family's first payment (on top of the monthly package).
-- memberships.registration_fee_cents records that it was actually charged, so it is only ever charged once per athlete per program.
alter table orgs add column if not exists registration_fee_cents integer check (registration_fee_cents is null or registration_fee_cents between 0 and 100000);
alter table memberships add column if not exists registration_fee_cents integer check (registration_fee_cents is null or registration_fee_cents >= 0);

create or replace function set_registration_fee(p_org uuid, p_cents integer) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_org_role(p_org, array['owner']::member_role[]) then raise exception 'Only the program owner can change this'; end if;
  if p_cents is not null and (p_cents < 0 or p_cents > 100000) then raise exception 'Keep the registration fee between $0 and $1,000'; end if;
  update orgs set registration_fee_cents = nullif(p_cents, 0) where id = p_org;
  insert into audit_log (actor, action, target, detail) values (auth.uid(), 'set_registration_fee', p_org::text, jsonb_build_object('cents', coalesce(p_cents, 0)));
end $$;
grant execute on function set_registration_fee(uuid, integer) to authenticated;

-- Game-Fit Loomis charges $50.
update orgs set registration_fee_cents = 5000 where slug = 'gamefit-loomis' and registration_fee_cents is null;
