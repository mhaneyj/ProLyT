-- Duplicate athletes: a parent can't add the same child twice, and owners can find and remove duplicates.

-- 1) Adding an athlete you already added returns the existing one instead of creating a copy.
create or replace function add_my_athlete(p_first text, p_last text, p_birth date, p_grad int, p_position text, p_gender text, p_signer text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_age int := age_on(p_birth);
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if coalesce(trim(p_first), '') = '' or coalesce(trim(p_last), '') = '' then raise exception 'Enter your athlete''s first and last name'; end if;
  if p_birth is null or v_age < 4 or v_age > 25 then raise exception 'Enter your athlete''s real birth date'; end if;
  if coalesce(length(trim(p_signer)), 0) < 3 then raise exception 'Type your full name'; end if;
  select a.id into v_id from athletes a join guardians g on g.athlete_id = a.id and g.user_id = auth.uid()
    where lower(trim(a.first_name)) = lower(trim(p_first)) and lower(trim(a.last_name)) = lower(trim(p_last)) and a.birth_date = p_birth limit 1;
  if v_id is not null then return v_id; end if;
  if (select count(*) from guardians where user_id = auth.uid()) >= 8 then raise exception 'That''s a lot of athletes. Contact support to add more.'; end if;
  insert into athletes (first_name, last_name, birth_date, grad_year, position, gender, created_by, parent_approved_at)
  values (trim(p_first), trim(p_last), p_birth, p_grad, nullif(trim(p_position), ''), nullif(p_gender, ''), auth.uid(), now())
  returning id into v_id;
  insert into guardians (athlete_id, user_id, relationship, is_primary) values (v_id, auth.uid(), 'parent', true);
  insert into consents (athlete_id, org_id, guardian_user_id, kind, version, signer_name)
  values (v_id, null, auth.uid(), 'parental_verification', 'add-my-athlete-2026-11', trim(p_signer));
  insert into audit_log (actor, action, target) values (auth.uid(), 'add_my_athlete', v_id::text);
  return v_id;
end $$;

-- 2) Athletes in this program that share a name and birth date.
create or replace function duplicate_athletes(p_org uuid)
returns table (grp text, athlete_id uuid, name text, birth_date date, created_at timestamptz, plans text, billed boolean, parent text)
language sql stable security definer set search_path = public as $$
  with a as (
    select x.id, x.first_name || ' ' || x.last_name nm, x.birth_date bd, x.created_at ca,
      lower(trim(x.first_name)) || '|' || lower(trim(x.last_name)) || '|' || x.birth_date::text k
    from athletes x join program_athletes pa on pa.athlete_id = x.id and pa.org_id = p_org and pa.status = 'active'
    where has_perm(p_org, 'roster.manage'))
  select a.k, a.id, a.nm, a.bd, a.ca,
    coalesce((select string_agg(p.name || ' (' || case m.status::text when 'pending' then 'unpaid' else m.status::text end || ')', ', ')
              from memberships m join plans p on p.id = m.plan_id where m.athlete_id = a.id and p.org_id = p_org and m.status in ('pending', 'active', 'past_due', 'paused')), ''),
    exists (select 1 from memberships m where m.athlete_id = a.id and m.stripe_subscription_id is not null and m.status in ('active', 'past_due', 'paused')),
    (select coalesce(nullif(pr.full_name, ''), pr.email) from guardians g join profiles pr on pr.id = g.user_id where g.athlete_id = a.id order by g.is_primary desc limit 1)
  from a where a.k in (select k from a group by k having count(*) > 1)
  order by a.k, a.ca;
$$;
grant execute on function duplicate_athletes(uuid) to authenticated;

-- 3) Remove one copy. Keeps the other, hands the removed copy's parents and age/medical records to it.
-- Refuses if the copy is paying through Stripe or has real history (sessions, results, film...).
create or replace function remove_duplicate_athlete(p_remove uuid, p_keep uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_org uuid; r record; v_n bigint; v_snap jsonb;
  v_safe text[] := array['card_seen','age_verifications','athlete_applications','challenges','guardians','medical_notes','memberships','posts','program_athletes','stints','consents','coverage_grants'];
begin
  if p_remove = p_keep then raise exception 'Pick two different records'; end if;
  select pa.org_id into v_org from program_athletes pa join program_athletes pb on pb.org_id = pa.org_id and pb.athlete_id = p_keep and pb.status = 'active'
    where pa.athlete_id = p_remove and pa.status = 'active' and has_perm(pa.org_id, 'roster.manage') limit 1;
  if v_org is null then raise exception 'You can''t manage both of these athletes'; end if;
  if not exists (select 1 from athletes a join athletes b on lower(trim(a.first_name)) = lower(trim(b.first_name)) and lower(trim(a.last_name)) = lower(trim(b.last_name)) and a.birth_date = b.birth_date
                 where a.id = p_remove and b.id = p_keep) then raise exception 'These two don''t share a name and birth date, so they aren''t duplicates'; end if;
  if exists (select 1 from memberships where athlete_id = p_remove and stripe_subscription_id is not null and status in ('active', 'past_due', 'paused')) then
    raise exception 'This copy is paying through Stripe. Keep that one and remove the other.'; end if;
  for r in select c.conrelid::regclass::text t, a.attname col from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
           where c.contype = 'f' and c.confrelid = 'athletes'::regclass loop
    if r.t = any (v_safe) then continue; end if;
    execute format('select count(*) from %s where %I = $1', r.t, r.col) into v_n using p_remove;
    if v_n > 0 then raise exception 'This record has history (%). Ask support to merge it instead.', r.t; end if;
  end loop;
  v_snap := jsonb_build_object('athlete', (select to_jsonb(a) - 'photo' from athletes a where a.id = p_remove),
    'memberships', coalesce((select jsonb_agg(to_jsonb(m)) from memberships m where m.athlete_id = p_remove), '[]'));
  insert into guardians (athlete_id, user_id, relationship, is_primary)
    select p_keep, g.user_id, g.relationship, false from guardians g where g.athlete_id = p_remove
    and not exists (select 1 from guardians k where k.athlete_id = p_keep and k.user_id = g.user_id);
  update medical_notes set athlete_id = p_keep where athlete_id = p_remove and not exists (select 1 from medical_notes where athlete_id = p_keep);
  update age_verifications set athlete_id = p_keep where athlete_id = p_remove and not exists (select 1 from age_verifications where athlete_id = p_keep);
  insert into audit_log (actor, action, target, detail) values (auth.uid(), 'remove_duplicate_athlete', p_remove::text, jsonb_build_object('org', v_org, 'kept', p_keep, 'removed', v_snap));
  delete from athletes where id = p_remove;
end $$;
grant execute on function remove_duplicate_athlete(uuid, uuid) to authenticated;
