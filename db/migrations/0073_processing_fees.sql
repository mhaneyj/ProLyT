-- Stripe's card processing fee is charged to ProLyt's account (families pay ProLyt), so it is passed on to the program
-- in the weekly settlement. payments.processing_fee_cents is Stripe's actual fee when we could read it; NULL means
-- "estimate it" (2.9% + 30 cents).
alter table payments add column if not exists processing_fee_cents int check (processing_fee_cents is null or processing_fee_cents >= 0);
alter table settlements add column if not exists processing_fee_cents int not null default 0;

create or replace function program_payouts(p_org uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when not has_perm(p_org, 'billing.manage') then null else jsonb_build_object(
    'connected', o.stripe_account_id is not null,
    'enabled', o.payouts_enabled,
    'fee_paid_by', o.fee_paid_by,
    'owed_cents', (select coalesce(sum(program_cents), 0) from settlements s where s.org_id = o.id and s.program_transfer_id is null),
    'recent', (select coalesce(jsonb_agg(row_to_json(x) order by x.period_end desc), '[]') from (
       select period_end, collected_cents, platform_fee_cents, processing_fee_cents, coach_cents, program_cents, program_transfer_id is not null sent
       from settlements where org_id = o.id order by period_end desc limit 6) x)
  ) end
  from orgs o where o.id = p_org;
$$;
