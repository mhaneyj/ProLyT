-- 18+ athletes control their own recruiting settings.
-- Until now only a guardian could set visibility, answer college requests or reply. An adult athlete
-- (a college player, or a senior who turned 18) with no parent on the account had nobody who could decide.
-- Rule: a guardian, or the athlete themself once they are 18. Nobody else — coaches and staff never qualify.
create or replace function recruiting_controller(p_athlete uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_guardian(p_athlete)
      or exists (select 1 from athletes a where a.id = p_athlete and a.user_id = auth.uid() and age_on(a.birth_date) >= 18)
$$;
grant execute on function recruiting_controller(uuid) to authenticated;

create or replace function set_recruiting(p_athlete uuid, p_state text, p_fields text[]) returns void
language plpgsql security definer set search_path = public as $$
declare a athletes%rowtype; v_fields text[] := coalesce(p_fields, '{}');
begin
  if not recruiting_controller(p_athlete) then raise exception 'Only a parent or guardian, or the athlete once they''re 18, can change this'; end if;
  if p_state not in ('hidden', 'visible', 'open') then raise exception 'Pick Hidden, Visible or Open to outreach'; end if;
  if not (v_fields <@ array['results', 'film', 'school', 'hometown', 'academics']::text[]) then raise exception 'Unknown field'; end if;
  select * into a from athletes where id = p_athlete for update;
  if p_state <> 'hidden' then
    if age_on(a.birth_date) < 13 then raise exception 'Athletes under 13 can''t be shown to colleges'; end if;
    if not recruit_class_ok(a.grad_year) then raise exception 'College Coach Pass is for athletes graduating in the next four classes. Add or fix the graduation year on the card.'; end if;
    if not exists (select 1 from program_athletes pa join orgs o on o.id = pa.org_id where pa.athlete_id = p_athlete and pa.status = 'active' and o.recruiting_enabled) then
      raise exception 'None of this athlete''s programs has turned on College Coach Pass yet'; end if;
  end if;
  update athletes set recruiting_state = p_state, recruiting_fields = v_fields, recruiting_set_by = auth.uid(), recruiting_set_at = now() where id = p_athlete;
  if a.recruiting_state is distinct from p_state then
    insert into recruiting_events (athlete_id, kind, actor, detail) values (p_athlete, 'state_changed', auth.uid(), jsonb_build_object('from', a.recruiting_state, 'to', p_state));
  end if;
  if a.recruiting_fields is distinct from v_fields then
    insert into recruiting_events (athlete_id, kind, actor, detail) values (p_athlete, 'fields_changed', auth.uid(), jsonb_build_object('fields', v_fields));
  end if;
end $$;

create or replace function family_interests(p_athlete uuid)
returns table (id uuid, school text, level text, name text, title text, role text, status text, created_at timestamptz, decided_at timestamptz)
language sql stable security definer set search_path = public as $$
  select i.id, s.name, s.level, coalesce(nullif(p.full_name, ''), p.email), m.title, m.role,
         case when i.status = 'pending' and not interest_live(i) then 'expired' else i.status end, i.created_at, i.decided_at
    from college_interest i join schools s on s.id = i.school_id join college_members m on m.user_id = i.user_id left join profiles p on p.id = i.user_id
   where i.athlete_id = p_athlete and recruiting_controller(p_athlete)
   order by (i.status = 'pending') desc, i.created_at desc
$$;

create or replace function decide_interest(p_id uuid, p_accept boolean, p_block boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare i college_interest%rowtype; s schools%rowtype;
begin
  select * into i from college_interest where id = p_id for update;
  if not found or not recruiting_controller(i.athlete_id) then raise exception 'Only a parent or guardian, or the athlete once they''re 18, can answer this'; end if;
  if not interest_live(i) then raise exception 'This request was already answered or has expired'; end if;
  select * into s from schools where id = i.school_id;
  if p_accept then
    if recruiting_effective(i.athlete_id) <> 'open' then raise exception 'Set this athlete to Open to outreach first'; end if;
    update college_interest set status = 'accepted', decided_at = now(), decided_by = auth.uid() where id = p_id;
  else
    update college_interest set status = 'declined', decided_at = now(), decided_by = auth.uid() where id = p_id;
    if p_block then
      insert into recruiting_blocks (athlete_id, school_id, by_user) values (i.athlete_id, i.school_id, auth.uid()) on conflict do nothing;
      update college_interest set status = 'declined', decided_at = now(), decided_by = auth.uid() where athlete_id = i.athlete_id and school_id = i.school_id and status in ('pending', 'accepted');
    end if;
  end if;
  insert into recruiting_events (athlete_id, kind, actor, detail)
  values (i.athlete_id, 'interest_decided', auth.uid(), jsonb_build_object('school', s.name, 'accepted', p_accept, 'blocked', coalesce(p_block, false) and not p_accept));
end $$;

create or replace function family_thread(p_interest uuid) returns table (id uuid, from_family boolean, body text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select cm.id, cm.from_family, cm.body, cm.created_at
    from college_messages cm join college_interest i on i.id = cm.interest_id
   where i.id = p_interest and recruiting_controller(i.athlete_id)
   order by cm.created_at
$$;

create or replace function family_reply(p_interest uuid, p_body text) returns void language plpgsql security definer set search_path = public as $$
declare i college_interest%rowtype; v_body text := btrim(coalesce(p_body, ''));
begin
  select * into i from college_interest where id = p_interest;
  if not found or not recruiting_controller(i.athlete_id) then raise exception 'Only a parent or guardian, or the athlete once they''re 18, can reply'; end if;
  if i.status <> 'accepted' then raise exception 'This conversation is closed'; end if;
  if length(v_body) = 0 then raise exception 'Write a message first'; end if;
  if length(v_body) > 1000 then raise exception 'Keep messages under 1,000 characters'; end if;
  insert into college_messages (interest_id, from_family, sender, body) values (i.id, true, auth.uid(), v_body);
end $$;

create or replace function close_interest(p_id uuid, p_block boolean default false) returns void language plpgsql security definer set search_path = public as $$
declare i college_interest%rowtype; v_school text;
begin
  select * into i from college_interest where id = p_id for update;
  if not found or not recruiting_controller(i.athlete_id) then raise exception 'Only a parent or guardian, or the athlete once they''re 18, can do this'; end if;
  update college_interest set status = 'declined', decided_at = now(), decided_by = auth.uid() where id = p_id and status in ('pending', 'accepted');
  if p_block then
    insert into recruiting_blocks (athlete_id, school_id, by_user) values (i.athlete_id, i.school_id, auth.uid()) on conflict do nothing;
    update college_interest set status = 'declined', decided_at = now(), decided_by = auth.uid() where athlete_id = i.athlete_id and school_id = i.school_id and status in ('pending', 'accepted');
  end if;
  select name into v_school from schools where id = i.school_id;
  insert into recruiting_events (athlete_id, kind, actor, detail) values (i.athlete_id, 'interest_closed', auth.uid(), jsonb_build_object('school', v_school, 'blocked', coalesce(p_block, false)));
end $$;

create or replace function report_college_coach(p_interest uuid, p_reason text, p_detail text default null) returns void language plpgsql security definer set search_path = public as $$
declare i college_interest%rowtype; v_school text;
begin
  select * into i from college_interest where id = p_interest for update;
  if not found or not recruiting_controller(i.athlete_id) then raise exception 'Only a parent or guardian, or the athlete once they''re 18, can report'; end if;
  insert into college_reports (interest_id, reporter, reason, detail) values (i.id, auth.uid(), p_reason, nullif(left(btrim(coalesce(p_detail, '')), 500), ''));
  update college_members set status = 'frozen' where user_id = i.user_id and status = 'active';
  perform close_interest(i.id, true);
  select name into v_school from schools where id = i.school_id;
  insert into recruiting_events (athlete_id, kind, actor, detail) values (i.athlete_id, 'reported', auth.uid(), jsonb_build_object('school', v_school));
  insert into audit_log (actor, action, target, detail) values (auth.uid(), 'college_report', i.user_id::text, jsonb_build_object('reason', p_reason));
end $$;
