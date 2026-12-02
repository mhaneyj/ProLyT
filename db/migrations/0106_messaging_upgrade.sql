-- Messaging upgrade: broadcasts to selected families, saved templates, read receipts, photos, "needs reply".

create table if not exists message_templates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs (id) on delete cascade,
  title text not null check (length(trim(title)) between 2 and 60),
  body text not null check (length(trim(body)) between 1 and 1500),
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);
alter table message_templates enable row level security;
drop policy if exists message_templates_staff on message_templates;
create policy message_templates_staff on message_templates for all using (is_staff(org_id)) with check (is_staff(org_id) and created_by = auth.uid());
grant select, insert, delete on message_templates to authenticated;

create table if not exists message_media (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null unique references messages (id) on delete cascade,
  mime text not null check (mime in ('image/jpeg', 'image/png', 'image/webp')),
  data bytea not null check (octet_length(data) <= 1500000),
  created_at timestamptz not null default now()
);
alter table message_media enable row level security;
drop policy if exists message_media_read on message_media;
create policy message_media_read on message_media for select using (
  exists (select 1 from messages m where m.id = message_id and m.deleted_at is null and thread_role(m.thread_id) is not null));
grant select on message_media to authenticated;

create or replace function send_message_photo(p_thread uuid, p_body text, p_photo bytea, p_mime text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if p_photo is null or octet_length(p_photo) > 1500000 then raise exception 'That photo is too big'; end if;
  if p_mime not in ('image/jpeg', 'image/png', 'image/webp') then raise exception 'Send a JPEG, PNG or WebP photo'; end if;
  v_id := send_message(p_thread, coalesce(nullif(trim(p_body), ''), '📷 Photo'));
  insert into message_media (message_id, mime, data) values (v_id, p_mime, p_photo);
  return v_id;
end $$;
grant execute on function send_message_photo(uuid, text, bytea, text) to authenticated;

create or replace function thread_media(p_thread uuid) returns table (message_id uuid, media_id uuid)
language sql stable security definer set search_path = public as $$
  select mm.message_id, mm.id from message_media mm join messages m on m.id = mm.message_id
  where m.thread_id = p_thread and m.deleted_at is null and thread_role(p_thread) is not null;
$$;
grant execute on function thread_media(uuid) to authenticated;

-- Staff only: who else in the conversation has opened it, and when.
create or replace function thread_seen(p_thread uuid) returns table (name text, last_read_at timestamptz)
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(p.full_name, ''), 'Family'), r.last_read_at
  from thread_audience(p_thread) au
  left join thread_reads r on r.thread_id = p_thread and r.user_id = au.user_id
  left join profiles p on p.id = au.user_id
  where thread_role(p_thread) = 'staff' and au.user_id <> auth.uid();
$$;
grant execute on function thread_seen(uuid) to authenticated;

-- Family conversations in my programs where the family spoke last and nobody on staff has answered.
create or replace function threads_needing_reply() returns setof uuid
language sql stable security definer set search_path = public as $$
  select t.id from threads t
  where t.kind = 'athlete' and is_staff(t.org_id)
    and (select m.sender_id from messages m where m.thread_id = t.id and m.deleted_at is null order by m.created_at desc limit 1) is not null
    and not exists (select 1 from org_members om where om.org_id = t.org_id and om.role in ('owner', 'coach')
      and om.user_id = (select m.sender_id from messages m where m.thread_id = t.id and m.deleted_at is null order by m.created_at desc limit 1));
$$;
grant execute on function threads_needing_reply() to authenticated;

-- One message to one family's thread (opened if needed). Returns null for families that blocked this sender or aren't active.
create or replace function staff_broadcast(p_org uuid, p_athlete uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_msg uuid;
begin
  if not has_perm(p_org, 'roster.manage') then raise exception 'Only owners can send to several families'; end if;
  if coalesce((select (features->>'messaging')::boolean from orgs where id = p_org), true) is false then raise exception 'Messaging is turned off for this program'; end if;
  if coalesce(length(trim(p_body)), 0) = 0 then raise exception 'Write a message first'; end if;
  if length(p_body) > 2000 then raise exception 'Keep messages under 2,000 characters'; end if;
  if not athlete_in_org(p_athlete, p_org) then return null; end if;
  if exists (select 1 from contact_blocks where athlete_id = p_athlete and blocked_user_id = auth.uid()) then return null; end if;
  select id into v_id from threads where org_id = p_org and athlete_id = p_athlete and kind = 'athlete';
  if v_id is null then insert into threads (org_id, kind, athlete_id, created_by) values (p_org, 'athlete', p_athlete, auth.uid()) returning id into v_id; end if;
  insert into messages (thread_id, sender_id, body) values (v_id, auth.uid(), trim(p_body)) returning id into v_msg;
  update threads set last_message_at = now() where id = v_id;
  insert into thread_reads (thread_id, user_id, last_read_at) values (v_id, auth.uid(), now())
    on conflict (thread_id, user_id) do update set last_read_at = now();
  insert into audit_log (actor, action, target, detail) values (auth.uid(), 'broadcast_message', p_athlete::text, jsonb_build_object('org', p_org, 'message', v_msg));
  return v_id;
end $$;
grant execute on function staff_broadcast(uuid, uuid, text) to authenticated;
