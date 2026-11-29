-- Coaches add players to their own roster, one at a time or from a pasted list.
-- Rules: staff with roster.manage only; players must be 13+ (younger kids join through a parent);
-- the player is NEVER shown to colleges by this. recruiting_state stays 'hidden' until the player
-- (or their parent, under 18) turns it on. Nothing here touches the recruiting columns.

create or replace function athlete_claimed(p_athlete uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from athletes a where a.id = p_athlete and a.user_id is not null)
      or exists (select 1 from guardians g where g.athlete_id = p_athlete)
$$;
revoke execute on function athlete_claimed(uuid) from public, anon;
grant execute on function athlete_claimed(uuid) to authenticated;

-- An invite link for a coach-added player. 18+ gets their own login; 13 to 17 goes to a parent to approve.
-- One open link per athlete and kind. Internal: callers check permission first.
create or replace function roster_invite_internal(p_athlete uuid, p_email text, p_token_hash text) returns text
language plpgsql security definer set search_path = public as $$
declare v_age int; v_kind text; v_email text := lower(trim(coalesce(p_email, '')));
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email'; end if;
  if coalesce(p_token_hash, '') !~ '^[0-9a-f]{64}$' then raise exception 'Bad token'; end if;
  if athlete_claimed(p_athlete) then raise exception 'This player already has an account'; end if;
  select age_on(birth_date) into v_age from athletes where id = p_athlete;
  v_kind := case when v_age >= 18 then 'athlete' else 'parent' end;
  update athlete_links set expires_at = now() where athlete_id = p_athlete and kind = v_kind and used_at is null and expires_at > now();
  insert into athlete_links (athlete_id, kind, email, token_hash, created_by) values (p_athlete, v_kind, v_email, p_token_hash, auth.uid());
  insert into audit_log (actor, action, target, detail) values (auth.uid(), 'roster_invite', p_athlete::text, jsonb_build_object('kind', v_kind));
  return v_kind;
end $$;
revoke execute on function roster_invite_internal(uuid, text, text) from public, anon, authenticated;

-- Add a player to the program (and optionally a team). Returns what happened.
-- 'added' = new profile, 'existing' = already in this program (just placed on the team).
create or replace function coach_add_player(p_org uuid, p_team uuid, p_first text, p_last text, p_birth date, p_grad int,
  p_position text, p_jersey text, p_email text, p_token_hash text)
returns table (athlete_id uuid, outcome text, invite_kind text)
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid; v_age int; v_first text := trim(coalesce(p_first, '')); v_last text := trim(coalesce(p_last, ''));
  v_pos text := nullif(trim(coalesce(p_position, '')), ''); v_jersey text := nullif(trim(coalesce(p_jersey, '')), '');
  v_email text := nullif(lower(trim(coalesce(p_email, ''))), ''); v_outcome text := 'added'; v_kind text;
begin
  if auth.uid() is null or not has_perm(p_org, 'roster.manage') then raise exception 'You can''t manage this program''s roster'; end if;
  if p_team is not null and not exists (select 1 from teams t where t.id = p_team and t.org_id = p_org and t.active) then raise exception 'Pick one of your teams'; end if;
  if v_first = '' or v_last = '' then raise exception 'Enter a first and last name'; end if;
  if length(v_first) > 60 or length(v_last) > 60 then raise exception 'That name is too long'; end if;
  if p_birth is null then raise exception 'Enter a birth date'; end if;
  v_age := age_on(p_birth);
  if v_age < 13 then raise exception 'Players under 13 join through a parent. Share your program sign-up link.'; end if;
  if v_age > 30 then raise exception 'Check the birth date'; end if;
  if p_grad is not null and (p_grad < 2020 or p_grad > 2045) then raise exception 'Check the graduation year'; end if;
  if v_pos is not null and length(v_pos) > 40 then raise exception 'Position is too long'; end if;
  if v_jersey is not null and length(v_jersey) > 4 then raise exception 'Jersey number is up to 4 characters'; end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email'; end if;

  select a.id into v_id from athletes a join program_athletes pa on pa.athlete_id = a.id and pa.org_id = p_org and pa.status = 'active'
   where lower(a.first_name) = lower(v_first) and lower(a.last_name) = lower(v_last) and a.birth_date = p_birth limit 1;
  if v_id is null then
    insert into athletes (first_name, last_name, birth_date, grad_year, position, created_by)
    values (v_first, v_last, p_birth, p_grad, v_pos, auth.uid()) returning id into v_id;
    insert into program_athletes (org_id, athlete_id, connected_by) values (p_org, v_id, auth.uid());
    insert into audit_log (actor, action, target, detail) values (auth.uid(), 'coach_add_player', v_id::text, jsonb_build_object('org', p_org));
  else
    v_outcome := 'existing';
  end if;

  if p_team is not null then
    perform set_team_member(p_team, v_id, true);
    update stints set jersey = coalesce(v_jersey, jersey), position = coalesce(v_pos, position)
     where stints.athlete_id = v_id and team_id = p_team and ended_on is null;
  end if;

  if v_email is not null and not athlete_claimed(v_id) then
    v_kind := roster_invite_internal(v_id, v_email, p_token_hash);
  end if;
  return query select v_id, v_outcome, v_kind;
end $$;

-- Send (or re-send) an invite for a player already on the program who hasn't claimed their profile.
create or replace function coach_invite_player(p_org uuid, p_athlete uuid, p_email text, p_token_hash text) returns text
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not has_perm(p_org, 'roster.manage') then raise exception 'You can''t manage this program''s roster'; end if;
  if not exists (select 1 from program_athletes pa where pa.org_id = p_org and pa.athlete_id = p_athlete and pa.status = 'active') then
    raise exception 'That player isn''t in your program';
  end if;
  return roster_invite_internal(p_athlete, p_email, p_token_hash);
end $$;

-- Per-roster-entry status for the roster page: jersey, whether the player has an account, invite state.
create or replace function roster_status(p_org uuid)
returns table (stint_id uuid, athlete_id uuid, jersey text, claimed boolean, invite text)
language sql stable security definer set search_path = public as $$
  select st.id, st.athlete_id, st.jersey, athlete_claimed(st.athlete_id),
    case when athlete_claimed(st.athlete_id) then 'joined'
         when exists (select 1 from athlete_links l where l.athlete_id = st.athlete_id and l.used_at is null and l.expires_at > now()) then 'sent'
         when exists (select 1 from athlete_links l where l.athlete_id = st.athlete_id) then 'expired'
         else 'none' end
  from stints st join teams t on t.id = st.team_id
  where t.org_id = p_org and st.ended_on is null and has_perm(p_org, 'roster.manage')
$$;

grant execute on function coach_add_player(uuid, uuid, text, text, date, int, text, text, text, text), coach_invite_player(uuid, uuid, text, text), roster_status(uuid) to authenticated;
