-- How a program takes family payments.
--   direct   : families pay the program's own Stripe account (the program is the seller); ProLyt takes an application fee on each charge;
--              the program pays its own coaches. ProLyt never holds the program's money.
--   platform : the older flow: families pay ProLyt's account and ProLyt sends weekly payouts. Kept so existing programs keep working.
alter table orgs add column if not exists payment_model text not null default 'platform' check (payment_model in ('direct', 'platform'));
update orgs set payment_model = 'direct' where slug = 'gamefit-loomis';
alter table orgs alter column payment_model set default 'direct';

-- In the direct model the program pays coaches outside ProLyt (payroll, bank transfer). The owner records it here.
create or replace function mark_coach_earnings_paid(p_org uuid, p_coach uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not has_perm(p_org, 'pay.manage') then raise exception 'Only the program''s paymaster can record coach payments'; end if;
  update coach_earnings set status = 'paid' where org_id = p_org and coach_id = p_coach and status = 'pending';
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function mark_coach_earnings_paid(uuid, uuid) to authenticated;
