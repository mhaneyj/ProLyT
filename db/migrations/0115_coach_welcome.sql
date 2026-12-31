-- First-time coach setup: which positions a coach works (used to sort their Pick shifts screen),
-- and when they finished the welcome so Today stops asking.
alter table org_members add column if not exists coach_positions text[] not null default '{}'
  check (cardinality(coach_positions) <= 12);
alter table org_members add column if not exists welcomed_at timestamptz;

create or replace function save_coach_welcome(p_org uuid, p_positions text[], p_done boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from org_members where org_id = p_org and user_id = auth.uid() and role = 'coach') then
    raise exception 'Coaches only';
  end if;
  if exists (select 1 from unnest(coalesce(p_positions, '{}')) p where p !~ '^[a-z0-9_]{2,20}$') then raise exception 'Unknown position'; end if;
  update org_members set coach_positions = coalesce(p_positions, coach_positions),
    welcomed_at = case when p_done then coalesce(welcomed_at, now()) else welcomed_at end
  where org_id = p_org and user_id = auth.uid() and role = 'coach';
end $$;
grant execute on function save_coach_welcome(uuid, text[], boolean) to authenticated;
