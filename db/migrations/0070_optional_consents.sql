-- Set the optional permissions for one athlete in one program. NULL leaves a permission as it is.
-- Giving a permission adds a signed record; taking it back stamps revoked_at (the record stays).
create or replace function set_optional_consents(p_athlete uuid, p_org uuid, p_media boolean, p_promo boolean, p_sms boolean, p_phone text, p_signer text)
returns void language plpgsql security definer set search_path = public as $$
declare v_signer text := btrim(coalesce(p_signer, '')); v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
        k consent_kind; want boolean;
begin
  if not is_guardian(p_athlete) and not (is_self(p_athlete) and athlete_age(p_athlete) >= 18) then raise exception 'Only the athlete''s family can change this'; end if;
  if not exists (select 1 from program_athletes pa where pa.athlete_id = p_athlete and pa.org_id = p_org and pa.status = 'active') then raise exception 'That athlete isn''t in this program'; end if;
  if v_signer = '' then select coalesce(nullif(full_name, ''), email, 'Parent') into v_signer from profiles where id = auth.uid(); end if;
  if p_sms is true and length(v_digits) not between 10 and 15 then raise exception 'Enter a mobile number to receive texts'; end if;
  foreach k in array array['media_release', 'promo_release', 'sms_opt_in']::consent_kind[] loop
    want := case k when 'media_release' then p_media when 'promo_release' then p_promo else p_sms end;
    if want is null then continue; end if;
    if want then
      if not exists (select 1 from consents c where c.athlete_id = p_athlete and c.org_id = p_org and c.kind = k and c.revoked_at is null
                       and (k <> 'sms_opt_in' or c.detail = v_digits)) then
        update consents set revoked_at = now() where athlete_id = p_athlete and org_id = p_org and kind = k and revoked_at is null; -- an old number
        insert into consents (athlete_id, org_id, guardian_user_id, kind, version, signer_name, detail)
        values (p_athlete, p_org, auth.uid(), k, '2026-11', v_signer, case when k = 'sms_opt_in' then v_digits end);
      end if;
    else
      update consents set revoked_at = now() where athlete_id = p_athlete and org_id = p_org and kind = k and revoked_at is null;
    end if;
  end loop;
end $$;

-- What a family has turned on, per program, for one athlete.
create or replace function optional_consents(p_athlete uuid)
returns table (org_id uuid, media boolean, promo boolean, sms boolean, phone text)
language sql stable security definer set search_path = public as $$
  select pa.org_id,
    exists (select 1 from consents c where c.athlete_id = pa.athlete_id and c.org_id = pa.org_id and c.kind = 'media_release' and c.revoked_at is null),
    exists (select 1 from consents c where c.athlete_id = pa.athlete_id and c.org_id = pa.org_id and c.kind::text = 'promo_release' and c.revoked_at is null),
    exists (select 1 from consents c where c.athlete_id = pa.athlete_id and c.org_id = pa.org_id and c.kind::text = 'sms_opt_in' and c.revoked_at is null),
    (select c.detail from consents c where c.athlete_id = pa.athlete_id and c.org_id = pa.org_id and c.kind::text = 'sms_opt_in' and c.revoked_at is null order by c.signed_at desc limit 1)
  from program_athletes pa where pa.athlete_id = p_athlete and pa.status = 'active' and is_family(p_athlete)
$$;
grant execute on function set_optional_consents(uuid, uuid, boolean, boolean, boolean, text, text), optional_consents(uuid) to authenticated;
