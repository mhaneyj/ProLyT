-- Skill ratings: a coach rates a few position skills 1 to 5 (from the after-practice debrief or by tapping).
-- Every rating is a coach's own call, stored with who gave it and at which session. Nothing is scored by a machine.
-- Film drills: film tagged with the drill it shows, so the same drill can be compared month to month.

create table if not exists skill_ratings (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references athletes (id) on delete cascade,
  org_id uuid not null references orgs (id) on delete cascade,
  coach_id uuid not null references auth.users (id),
  session_id uuid references sessions (id) on delete set null,
  skill text not null check (skill ~ '^[a-z0-9_]{2,30}$'),
  rating smallint not null check (rating between 1 and 5),
  rated_at timestamptz not null default now()
);
create unique index if not exists skill_ratings_once_per_session on skill_ratings (athlete_id, skill, session_id) where session_id is not null;
create index if not exists skill_ratings_athlete on skill_ratings (athlete_id, skill, rated_at);

alter table skill_ratings enable row level security;
drop policy if exists skill_ratings_read on skill_ratings;
create policy skill_ratings_read on skill_ratings for select using (is_family(athlete_id) or is_staff(org_id));
revoke insert, update, delete on skill_ratings from authenticated;
grant select on skill_ratings to authenticated;

-- One rating for one athlete and skill at one session (a second save at the same session replaces the first).
create or replace function save_skill_rating(p_session uuid, p_athlete uuid, p_skill text, p_rating int)
returns void language plpgsql security definer set search_path = public as $$
declare s sessions%rowtype;
begin
  select * into s from sessions where id = p_session;
  if not found then raise exception 'Unknown session'; end if;
  if not has_perm(s.org_id, 'results.log') then raise exception 'Coaches only'; end if;
  if p_skill is null or p_skill !~ '^[a-z0-9_]{2,30}$' then raise exception 'Unknown skill'; end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then raise exception 'Ratings are 1 to 5'; end if;
  if not exists (select 1 from attendance where session_id = p_session and athlete_id = p_athlete and status = 'present') then
    raise exception 'Only athletes checked in at this session can be rated';
  end if;
  insert into skill_ratings (athlete_id, org_id, coach_id, session_id, skill, rating)
  values (p_athlete, s.org_id, auth.uid(), p_session, p_skill, p_rating)
  on conflict (athlete_id, skill, session_id) where session_id is not null
  do update set rating = excluded.rating, coach_id = excluded.coach_id, rated_at = now();
end $$;
grant execute on function save_skill_rating(uuid, uuid, text, int) to authenticated;

alter table film add column if not exists drill text check (drill is null or drill ~ '^[a-z0-9_]{2,30}$');
create index if not exists film_athlete_drill on film (athlete_id, drill, created_at) where drill is not null;
