-- "Enter a real phone number" blocked families from saving an address (or anything else) when the phone already on file
-- was an older entry that didn't meet the 7-15 digit rule: the old number was re-checked on every save.
-- Now a phone that hasn't changed is left alone, an extension ("ext 12", "x12", "#12") isn't counted, and the message says what to type.
create or replace function set_guardian_contact(p_athlete uuid, p_phone text, p_street text, p_city text, p_state text, p_zip text)
returns void language plpgsql security definer set search_path = public as $$
declare v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
        v_name text; v_exists boolean; v_cur text;
begin
  if not is_guardian(p_athlete) then raise exception 'Only a parent or guardian can change this'; end if;
  select guardian_phone into v_cur from medical_notes where athlete_id = p_athlete;
  if v_phone is not null and v_phone is distinct from v_cur
     and length(regexp_replace(regexp_replace(v_phone, '(ext\.?|extension|x|#).*$', '', 'i'), '\D', '', 'g')) not between 7 and 15 then
    raise exception 'That phone number looks incomplete. Enter it with area code, like (916) 555-0142.';
  end if;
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
    v_name := coalesce(nullif((select full_name from profiles where id = auth.uid()), ''), (select email from profiles where id = auth.uid()), 'Parent');
    insert into medical_notes (athlete_id, emergency_name, emergency_phone, guardian_phone, guardian_street, guardian_city, guardian_state, guardian_zip)
    values (p_athlete, v_name, coalesce(v_phone, 'not given'), v_phone, nullif(btrim(coalesce(p_street, '')), ''), nullif(btrim(coalesce(p_city, '')), ''),
            nullif(btrim(coalesce(p_state, '')), ''), nullif(btrim(coalesce(p_zip, '')), ''));
  end if;
end $$;
