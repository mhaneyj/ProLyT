-- Real action shots from practice or a tournament. A coach uploads one; it only goes on the card when a parent picks it.
-- Coaches can upload only when the family signed this program's photo and video release.
alter table athlete_ai_photos add column if not exists source text not null default 'ai' check (source in ('ai', 'coach'));
grant select (source) on athlete_ai_photos to authenticated;

create or replace function add_coach_action_shot(p_athlete uuid, p_image bytea, p_mime text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_n int;
begin
  if not perm_for_athlete(p_athlete, 'film.manage') then raise exception 'Only coaches with film access can add action shots'; end if;
  if not exists (select 1 from consents c join program_athletes pa on pa.athlete_id = c.athlete_id and pa.org_id = c.org_id and pa.status = 'active'
                 where c.athlete_id = p_athlete and c.kind = 'media_release' and c.revoked_at is null and has_perm(c.org_id, 'film.manage')) then
    raise exception 'This family hasn''t signed the photo release, so photos can''t be added';
  end if;
  if p_mime not in ('image/jpeg', 'image/png', 'image/webp') then raise exception 'Use a JPG or PNG photo'; end if;
  if p_image is null or length(p_image) = 0 or length(p_image) > 3 * 1024 * 1024 then raise exception 'That photo is too big. Try another.'; end if;
  select count(*) into v_n from athlete_ai_photos where athlete_id = p_athlete and source = 'coach' and created_at >= date_trunc('month', now());
  if v_n >= 12 then raise exception 'That''s 12 action shots for this athlete this month'; end if;
  insert into athlete_ai_photos (athlete_id, status, image, mime, note, created_by, source)
  values (p_athlete, 'ready', p_image, p_mime, 'From practice', auth.uid(), 'coach') returning id into v_id;
  return v_id;
end $$;
revoke execute on function add_coach_action_shot(uuid, bytea, text) from public, anon;
grant execute on function add_coach_action_shot(uuid, bytea, text) to authenticated;
