-- The Game-Fit player application, filled in digitally by the player or a parent. It lives on the athlete's profile
-- for this program so coaches can plan development from it. The paper packet PDF is retired.
update orgs set packet_url = null where packet_url is not null;
alter table orgs add column if not exists application_enabled boolean not null default false;
update orgs set application_enabled = true where slug = 'gamefit-loomis';

create table if not exists athlete_applications (
  athlete_id uuid not null references athletes (id) on delete cascade,
  org_id uuid not null references orgs (id) on delete cascade,
  experience text check (experience is null or experience in ('new', '1-2', '3-4', '5+')),
  level text check (level is null or level in ('none', 'youth', 'middle_school', 'freshman', 'jv', 'varsity', 'club', 'college', 'adult')),
  team text check (team is null or length(team) <= 80),
  positions text[] not null default '{}' check (cardinality(positions) <= 4),
  goals text[] not null default '{}' check (cardinality(goals) <= 5),
  improve text[] not null default '{}' check (cardinality(improve) <= 5),
  other_sports text[] not null default '{}' check (cardinality(other_sports) <= 4),
  strengths text check (strengths is null or length(strengths) <= 200),
  why text check (why is null or length(why) <= 200),
  fav_player text check (fav_player is null or length(fav_player) <= 60),
  hype_song text check (hype_song is null or length(hype_song) <= 80),
  shirt_size text check (shirt_size is null or shirt_size in ('YS', 'YM', 'YL', 'AS', 'AM', 'AL', 'AXL', 'A2XL')),
  how_heard text check (how_heard is null or length(how_heard) <= 60),
  completed_at timestamptz,
  updated_by uuid references auth.users (id),
  updated_at timestamptz not null default now(),
  primary key (athlete_id, org_id)
);
alter table athlete_applications enable row level security;
drop policy if exists athlete_applications_read on athlete_applications;
-- The family always; coaches only of a program the athlete is actively in.
create policy athlete_applications_read on athlete_applications for select
  using (is_family(athlete_id) or (is_staff(org_id) and athlete_in_org(athlete_id, org_id)));
revoke all on athlete_applications from public, anon, authenticated;
grant select on athlete_applications to authenticated;

create or replace function app_text(p jsonb, k text, n int) returns text language sql immutable as $$
  select nullif(left(btrim(coalesce(p ->> k, '')), n), '');
$$;
create or replace function app_list(p jsonb, k text, maxn int) returns text[] language sql immutable as $$
  -- Keeps the order the player picked in (first pick = first choice), drops blanks and repeats, caps the count.
  select coalesce(array_agg(v order by o), '{}') from (
    select v, min(ord) o from (
      select left(btrim(x), 40) v, ord from jsonb_array_elements_text(case when jsonb_typeof(p -> k) = 'array' then p -> k else '[]'::jsonb end) with ordinality t(x, ord)
      where btrim(x) <> '') s group by v order by min(ord) limit maxn) z;
$$;

-- Saves (or updates) the application. Only the athlete's family, and only for a program the athlete is in.
-- p_complete marks it finished; a partial save keeps what was typed so far.
create or replace function save_application(p_athlete uuid, p_org uuid, p_data jsonb, p_complete boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare v_exp text := app_text(p_data, 'experience', 10); v_level text := app_text(p_data, 'level', 20); v_shirt text := app_text(p_data, 'shirt_size', 6);
begin
  if not is_family(p_athlete) then raise exception 'Only the athlete or their parent can fill this in'; end if;
  if not athlete_in_org(p_athlete, p_org) then raise exception 'This athlete is not in that program'; end if;
  if v_exp is not null and v_exp not in ('new', '1-2', '3-4', '5+') then raise exception 'Pick how long you have played'; end if;
  if v_level is not null and v_level not in ('none', 'youth', 'middle_school', 'freshman', 'jv', 'varsity', 'club', 'college', 'adult') then raise exception 'Pick a level'; end if;
  if v_shirt is not null and v_shirt not in ('YS', 'YM', 'YL', 'AS', 'AM', 'AL', 'AXL', 'A2XL') then raise exception 'Pick a shirt size'; end if;
  insert into athlete_applications (athlete_id, org_id, experience, level, team, positions, goals, improve, other_sports, strengths, why, fav_player, hype_song, shirt_size, how_heard, completed_at, updated_by)
  values (p_athlete, p_org, v_exp, v_level, app_text(p_data, 'team', 80), app_list(p_data, 'positions', 4), app_list(p_data, 'goals', 5), app_list(p_data, 'improve', 5),
          app_list(p_data, 'other_sports', 4), app_text(p_data, 'strengths', 200), app_text(p_data, 'why', 200), app_text(p_data, 'fav_player', 60),
          app_text(p_data, 'hype_song', 80), v_shirt, app_text(p_data, 'how_heard', 60), case when p_complete then now() end, auth.uid())
  on conflict (athlete_id, org_id) do update set
    experience = excluded.experience, level = excluded.level, team = excluded.team, positions = excluded.positions, goals = excluded.goals,
    improve = excluded.improve, other_sports = excluded.other_sports, strengths = excluded.strengths, why = excluded.why, fav_player = excluded.fav_player,
    hype_song = excluded.hype_song, shirt_size = excluded.shirt_size, how_heard = excluded.how_heard,
    completed_at = case when p_complete then coalesce(athlete_applications.completed_at, now()) else athlete_applications.completed_at end,
    updated_by = auth.uid(), updated_at = now();
end $$;
grant execute on function save_application(uuid, uuid, jsonb, boolean) to authenticated;
