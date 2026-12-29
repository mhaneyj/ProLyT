-- Removing a duplicate athlete was refused for things the app creates by itself: a message thread, card packs, a ranking score,
-- reminders. Those no longer count as history. Messages move to the record that stays. Real history (sessions, results, film,
-- payments) still refuses, now in plain words.
create or replace function remove_duplicate_athlete(p_remove uuid, p_keep uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_org uuid; r record; v_n bigint; v_snap jsonb; v_to uuid; v_same boolean;
  v_safe text[] := array['card_seen','age_verifications','athlete_applications','challenges','guardians','medical_notes','memberships','posts','program_athletes','stints','consents','coverage_grants',
    'threads','card_packs','power_scores','nudges','team_requests'];
begin
  if p_remove = p_keep then raise exception 'Pick two different records'; end if;
  select pa.org_id into v_org from program_athletes pa join program_athletes pb on pb.org_id = pa.org_id and pb.athlete_id = p_keep and pb.status = 'active'
    where pa.athlete_id = p_remove and pa.status = 'active' and has_perm(pa.org_id, 'roster.manage') limit 1;
  if v_org is null then raise exception 'You can''t manage both of these athletes'; end if;
  if not exists (select 1 from athletes a join athletes b on lower(trim(a.first_name)) = lower(trim(b.first_name)) and lower(trim(a.last_name)) = lower(trim(b.last_name)) and a.birth_date = b.birth_date
                 where a.id = p_remove and b.id = p_keep) then raise exception 'These two don''t share a name and birth date, so they aren''t duplicates'; end if;
  if exists (select 1 from memberships where athlete_id = p_remove and stripe_subscription_id is not null and status in ('active', 'past_due', 'paused')) then
    if exists (select 1 from memberships where athlete_id = p_keep and stripe_subscription_id is not null and status in ('active', 'past_due', 'paused')) then
      raise exception 'Both copies are paying through Stripe, so this family may be billed twice. Cancel one plan first, then ask support to merge them.'; end if;
    raise exception 'This copy is paying through Stripe. Keep that one and remove the other.'; end if;
  if exists (select 1 from payments p join memberships m on m.id = p.membership_id where m.athlete_id = p_remove) then
    raise exception 'This copy has payments on record. Keep it and remove the other, or ask support to merge them.'; end if;
  for r in select c.conrelid::regclass::text t, a.attname col from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
           where c.contype = 'f' and c.confrelid = 'athletes'::regclass loop
    if r.t = any (v_safe) then continue; end if;
    execute format('select count(*) from %s where %I = $1', r.t, r.col) into v_n using p_remove;
    if v_n > 0 then raise exception 'This record has history (%). Ask support to merge it instead.', replace(r.t, '_', ' '); end if;
  end loop;
  -- Messages follow the athlete, but only when both copies have the same parents: one parent's messages are never shown to another.
  select not exists ((select user_id from guardians where athlete_id = p_remove except select user_id from guardians where athlete_id = p_keep)
           union all (select user_id from guardians where athlete_id = p_keep except select user_id from guardians where athlete_id = p_remove)) into v_same;
  for r in select t.id, t.org_id, t.last_message_at from threads t where t.athlete_id = p_remove loop
    if not exists (select 1 from messages where thread_id = r.id) then continue; end if; -- an empty thread goes with the copy
    if not v_same then raise exception 'These copies have different parents and messages between them. Ask support to merge them.'; end if;
    select id into v_to from threads where athlete_id = p_keep and org_id = r.org_id and kind = 'athlete';
    if v_to is null then update threads set athlete_id = p_keep where id = r.id;
    else
      update messages set thread_id = v_to where thread_id = r.id;
      update threads set last_message_at = greatest(last_message_at, r.last_message_at) where id = v_to;
    end if;
  end loop;
  v_snap := jsonb_build_object('athlete', (select to_jsonb(a) - 'photo' from athletes a where a.id = p_remove),
    'memberships', coalesce((select jsonb_agg(to_jsonb(m)) from memberships m where m.athlete_id = p_remove), '[]'));
  insert into guardians (athlete_id, user_id, relationship, is_primary)
    select p_keep, g.user_id, g.relationship, false from guardians g where g.athlete_id = p_remove
    and not exists (select 1 from guardians k where k.athlete_id = p_keep and k.user_id = g.user_id);
  update medical_notes set athlete_id = p_keep where athlete_id = p_remove and not exists (select 1 from medical_notes where athlete_id = p_keep);
  update age_verifications set athlete_id = p_keep where athlete_id = p_remove and not exists (select 1 from age_verifications where athlete_id = p_keep);
  -- Same child, same birth date: an age already verified on either copy counts, so the family isn't asked again.
  update athletes k set age_verified_at = x.age_verified_at from athletes x where k.id = p_keep and x.id = p_remove and k.age_verified_at is null and x.age_verified_at is not null;
  update athlete_applications ap set athlete_id = p_keep where ap.athlete_id = p_remove
    and not exists (select 1 from athlete_applications k where k.athlete_id = p_keep and k.org_id = ap.org_id);
  insert into audit_log (actor, action, target, detail) values (auth.uid(), 'remove_duplicate_athlete', p_remove::text, jsonb_build_object('org', v_org, 'kept', p_keep, 'removed', v_snap));
  delete from athletes where id = p_remove;
end $$;
grant execute on function remove_duplicate_athlete(uuid, uuid) to authenticated;
