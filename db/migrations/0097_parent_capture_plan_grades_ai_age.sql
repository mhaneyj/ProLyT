-- 1. Parent details land on the parent's own profile at registration (name they signed with, phone they gave).
create or replace function capture_parent_details(p_name text, p_phone text)
returns void language plpgsql security definer set search_path = public as $$
declare v_name text := nullif(btrim(coalesce(p_name, '')), ''); v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
begin
  if auth.uid() is null then return; end if;
  if v_name is not null and length(v_name) between 2 and 80 then
    update profiles set full_name = v_name
    where id = auth.uid() and (coalesce(btrim(full_name), '') = '' or position('@' in full_name) > 0);
  end if;
  if v_phone is not null and length(v_phone) <= 30 then
    update profiles set phone = v_phone where id = auth.uid() and coalesce(btrim(phone), '') = '';
  end if;
end $$;
grant execute on function capture_parent_details(text, text) to authenticated;

-- Backfill: guardians whose profile name is blank or an email get the name they signed with; blank phones get the guardian phone.
update profiles p set full_name = user_signed_name(p.id)
where (coalesce(btrim(p.full_name), '') = '' or position('@' in p.full_name) > 0) and user_signed_name(p.id) is not null;
update profiles p set phone = (select mn.guardian_phone from guardians g join medical_notes mn on mn.athlete_id = g.athlete_id
                               where g.user_id = p.id and mn.guardian_phone is not null order by g.is_primary desc limit 1)
where coalesce(btrim(p.phone), '') = '';

-- 2. A plan can be limited to a range of school grades (Lem's class: grades 6 to 8).
alter table plans add column if not exists min_grade int check (min_grade between 0 and 12);
alter table plans add column if not exists max_grade int check (max_grade between 0 and 12);
-- Drop first: on production this rule was already there but the update was not recorded, which blocked every later update.
alter table plans drop constraint if exists plans_grade_range;
alter table plans add constraint plans_grade_range check (min_grade is null or max_grade is null or min_grade <= max_grade) not valid;

create or replace function plan_grade_ok(p_plan uuid, p_athlete uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when p.min_grade is null and p.max_grade is null then null
    when a.grad_year is null then 'Add ' || a.first_name || '''s class year (graduation year) before choosing this plan.'
    when grade_of(a.grad_year) between coalesce(p.min_grade, 0) and coalesce(p.max_grade, 12) then null
    else 'This plan is for grades ' || coalesce(p.min_grade, 0) || ' to ' || coalesce(p.max_grade, 12) || '.' end
  from plans p, athletes a where p.id = p_plan and a.id = p_athlete;
$$;
revoke execute on function plan_grade_ok(uuid, uuid) from public, anon, authenticated;

-- Families can't pick a plan outside its grades, however they get there. Coaches and server jobs (no signed-in user) can.
create or replace function memberships_grade_gate() returns trigger language plpgsql security definer set search_path = public as $$
declare v_msg text;
begin
  if auth.uid() is null then return new; end if;
  v_msg := plan_grade_ok(new.plan_id, new.athlete_id);
  if v_msg is not null then raise exception '%', v_msg; end if;
  return new;
end $$;
drop trigger if exists memberships_grade_gate on memberships;
create trigger memberships_grade_gate before insert on memberships for each row execute function memberships_grade_gate();

-- 3. AI age check: server-only functions (not granted to anyone; the app calls them as the service).
create or replace function age_ai_approve(p_verification uuid, p_birth date, p_note text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v age_verifications%rowtype;
begin
  select * into v from age_verifications where id = p_verification and status = 'pending' and purpose = 'age' for update;
  if not found then return false; end if;
  if p_birth is null or p_birth > current_date or p_birth < current_date - interval '30 years' then return false; end if;
  update age_verifications set status = 'approved', reviewed_by = null, reviewed_at = now(), doc_data = null, doc_deleted_at = now(),
    verified_birth_date = p_birth, note = left(nullif(btrim(p_note), ''), 500) where id = p_verification;
  update athletes set birth_date = p_birth, age_verified_at = now() where id = v.athlete_id;
  insert into audit_log (actor, action, target, detail) values (null, 'ai_approve_age', p_verification::text, jsonb_build_object('birth', p_birth));
  return true;
end $$;
revoke all on function age_ai_approve(uuid, date, text) from public, anon, authenticated;

create or replace function age_ai_note(p_verification uuid, p_note text) returns void
language sql security definer set search_path = public as $$
  update age_verifications set note = left(nullif(btrim(p_note), ''), 500) where id = p_verification and status = 'pending';
$$;
revoke all on function age_ai_note(uuid, text) from public, anon, authenticated;
