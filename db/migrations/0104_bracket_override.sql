-- Move an athlete up (or down) an age bracket for team placement. Birth date and age checks are untouched; this only changes which group they are suggested for.
alter table program_athletes add column if not exists bracket_override text check (bracket_override in ('youth', 'middle', 'high-school'));

create or replace function set_bracket_override(p_athlete uuid, p_group text) returns void
language plpgsql security definer set search_path = public as $$
declare v_org uuid;
begin
  if p_group is not null and p_group not in ('youth', 'middle', 'high-school') then raise exception 'Pick Youth, Middle or High School'; end if;
  select pa.org_id into v_org from program_athletes pa where pa.athlete_id = p_athlete and pa.status = 'active' and has_perm(pa.org_id, 'roster.manage') limit 1;
  if v_org is null then raise exception 'You can''t manage this athlete'; end if;
  update program_athletes set bracket_override = p_group where org_id = v_org and athlete_id = p_athlete;
  insert into audit_log (actor, action, target, detail) values (auth.uid(), 'bracket_override', p_athlete::text, jsonb_build_object('org', v_org, 'group', p_group));
end $$;
grant execute on function set_bracket_override(uuid, text) to authenticated;
