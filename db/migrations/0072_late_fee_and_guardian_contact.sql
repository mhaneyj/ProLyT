-- A parent saves their phone and address for one athlete. Parents only; creates the record if none exists yet.
create or replace function set_guardian_contact(p_athlete uuid, p_phone text, p_street text, p_city text, p_state text, p_zip text)
returns void language plpgsql security definer set search_path = public as $$
declare v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
        v_name text; v_exists boolean;
begin
  if not is_guardian(p_athlete) then raise exception 'Only a parent or guardian can change this'; end if;
  if v_phone is not null and length(regexp_replace(v_phone, '\D', '', 'g')) not between 7 and 15 then raise exception 'Enter a real phone number'; end if;
  if length(coalesce(p_street, '')) > 120 or length(coalesce(p_city, '')) > 60 or length(coalesce(p_state, '')) > 30 or length(coalesce(p_zip, '')) > 12 then
    raise exception 'That address is too long';
  end if;
  select exists (select 1 from medical_notes where athlete_id = p_athlete) into v_exists;
  if v_exists then
    update medical_notes set guardian_phone = v_phone, guardian_street = nullif(btrim(coalesce(p_street, '')), ''),
      guardian_city = nullif(btrim(coalesce(p_city, '')), ''), guardian_state = nullif(btrim(coalesce(p_state, '')), ''),
      guardian_zip = nullif(btrim(coalesce(p_zip, '')), ''), updated_at = now()
     where athlete_id = p_athlete;
  else
    select coalesce(nullif(full_name, ''), email, 'Parent') into v_name from profiles where id = auth.uid();
    insert into medical_notes (athlete_id, emergency_name, emergency_phone, guardian_phone, guardian_street, guardian_city, guardian_state, guardian_zip)
    values (p_athlete, v_name, coalesce(v_phone, 'not given'), v_phone, nullif(btrim(coalesce(p_street, '')), ''), nullif(btrim(coalesce(p_city, '')), ''),
            nullif(btrim(coalesce(p_state, '')), ''), nullif(btrim(coalesce(p_zip, '')), ''));
  end if;
end $$;

-- The owner sets the program's late payment fee in dollars-as-cents. 0 or empty turns it off.
create or replace function set_late_fee(p_org uuid, p_cents integer) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_org_role(p_org, array['owner']::member_role[]) then raise exception 'Only the program owner can change this'; end if;
  if p_cents is not null and (p_cents < 0 or p_cents > 50000) then raise exception 'Keep the late fee between $0 and $500'; end if;
  update orgs set late_fee_cents = nullif(p_cents, 0) where id = p_org;
  insert into audit_log (actor, action, target, detail) values (auth.uid(), 'set_late_fee', p_org::text, jsonb_build_object('cents', coalesce(p_cents, 0)));
end $$;

-- A parent (or an 18+ athlete) agrees to the program's current late fee. Does nothing if the program has none.
create or replace function accept_late_fee(p_athlete uuid, p_org uuid, p_signer text) returns void
language plpgsql security definer set search_path = public as $$
declare v_cents integer; v_version text;
begin
  select late_fee_cents into v_cents from orgs where id = p_org;
  if coalesce(v_cents, 0) <= 0 then return; end if;
  if not is_family(p_athlete) then raise exception 'Only the athlete''s family can accept this'; end if;
  if coalesce(length(btrim(p_signer)), 0) < 2 then raise exception 'Type your full name to sign'; end if;
  v_version := 'fee-' || v_cents;
  if exists (select 1 from consents c where c.athlete_id = p_athlete and c.org_id = p_org and c.kind = 'late_fee' and c.version = v_version and c.revoked_at is null) then return; end if;
  insert into consents (athlete_id, org_id, guardian_user_id, kind, version, signer_name) values (p_athlete, p_org, auth.uid(), 'late_fee', v_version, btrim(p_signer));
end $$;
grant execute on function set_guardian_contact(uuid, text, text, text, text, text), set_late_fee(uuid, integer), accept_late_fee(uuid, uuid, text) to authenticated;
