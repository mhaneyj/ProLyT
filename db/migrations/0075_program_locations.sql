-- Where a program trains, and on which days. Families see it on their schedule; coaches get it as a preset when posting a session.
create table if not exists program_locations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs (id) on delete cascade,
  name text not null check (length(name) between 2 and 80),
  kind text not null default 'field' check (kind in ('field', 'gym', 'other')),
  address text check (address is null or length(address) <= 160),
  weekdays smallint[] not null default '{}' check (weekdays <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]), -- 0 = Sunday
  notes text check (notes is null or length(notes) <= 200),
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists program_locations_org on program_locations (org_id) where active;
alter table program_locations enable row level security;
drop policy if exists program_locations_read on program_locations;
create policy program_locations_read on program_locations for select using (is_staff(org_id) or org_id in (select my_org_ids()));
grant select on program_locations to authenticated;

create or replace function save_program_location(p_org uuid, p_id uuid, p_name text, p_kind text, p_address text, p_weekdays integer[], p_notes text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_days smallint[];
begin
  if not has_perm(p_org, 'sessions.manage_all') then raise exception 'Only the program owner can change training locations'; end if;
  if length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Give the location a name'; end if;
  if p_kind not in ('field', 'gym', 'other') then raise exception 'Pick field, gym or other'; end if;
  select coalesce(array_agg(distinct d::smallint order by d::smallint), '{}') into v_days from unnest(coalesce(p_weekdays, '{}')) d where d between 0 and 6;
  if p_id is null then
    insert into program_locations (org_id, name, kind, address, weekdays, notes, sort)
    values (p_org, btrim(p_name), p_kind, nullif(btrim(coalesce(p_address, '')), ''), v_days, nullif(btrim(coalesce(p_notes, '')), ''),
            coalesce((select max(sort) + 1 from program_locations where org_id = p_org), 0)) returning id into v_id;
  else
    update program_locations set name = btrim(p_name), kind = p_kind, address = nullif(btrim(coalesce(p_address, '')), ''), weekdays = v_days,
           notes = nullif(btrim(coalesce(p_notes, '')), '') where id = p_id and org_id = p_org returning id into v_id;
    if v_id is null then raise exception 'That location isn''t in your program'; end if;
  end if;
  return v_id;
end $$;

create or replace function remove_program_location(p_org uuid, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_perm(p_org, 'sessions.manage_all') then raise exception 'Only the program owner can change training locations'; end if;
  update program_locations set active = false where id = p_id and org_id = p_org;
end $$;
grant execute on function save_program_location(uuid, uuid, text, text, text, integer[], text), remove_program_location(uuid, uuid) to authenticated;

-- Game-Fit Loomis: field work at Sierra College (Sundays, plus a second day to be set) and gym work Wednesdays at Anytime Fitness in Rocklin.
insert into program_locations (org_id, name, kind, address, weekdays, sort)
select o.id, v.name, v.kind, v.address, v.days, v.sort from orgs o,
  (values ('Sierra College football field', 'field', '5000 Rocklin Rd, Rocklin, CA 95677', array[0]::smallint[], 0),
          ('Anytime Fitness Rocklin', 'gym', '3001 Stanford Ranch Rd, Rocklin, CA 95765', array[3]::smallint[], 1)) as v(name, kind, address, days, sort)
where o.slug = 'gamefit-loomis' and not exists (select 1 from program_locations l where l.org_id = o.id);
