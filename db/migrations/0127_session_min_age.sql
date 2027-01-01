-- Sessions can have a minimum age. Families can't book an athlete younger than that on the session's date (coaches and
-- owners still can, at the field). Game-Fit Loomis: Coach Lem's Wednesday class is ages 11 and up from January 13
-- (January 6 is open to all youth). Younger athletes train Tuesdays and Thursdays, plus camps.
alter table sessions add column if not exists min_age int check (min_age is null or min_age between 3 and 25);

create or replace function enforce_session_min_age() returns trigger
language plpgsql security definer set search_path = public as $$
declare s sessions%rowtype; born date;
begin
  select * into s from sessions where id = new.session_id;
  if s.min_age is null or is_staff(s.org_id) then return new; end if;
  select birth_date into born from athletes where id = new.athlete_id;
  if born is not null and born > ((s.starts_at at time zone 'America/Los_Angeles')::date - make_interval(years => s.min_age))::date then
    raise exception '% is for ages % and up. Book a Tuesday or Thursday practice instead.', s.title, s.min_age;
  end if;
  return new;
end $$;
drop trigger if exists session_athletes_min_age on session_athletes;
create trigger session_athletes_min_age before insert on session_athletes for each row execute function enforce_session_min_age();

update sessions s set min_age = 11
from orgs o where o.id = s.org_id and o.slug = 'gamefit-loomis' and s.title = 'Coach Lem''s class'
  and s.starts_at >= timestamptz '2027-01-13 00:00 America/Los_Angeles';

-- Athletes booked into those classes who are under 11 on the class date come off them.
delete from session_athletes sa using sessions s, orgs o, athletes a
where s.id = sa.session_id and o.id = s.org_id and o.slug = 'gamefit-loomis' and a.id = sa.athlete_id
  and s.min_age is not null and s.starts_at > now()
  and a.birth_date > ((s.starts_at at time zone 'America/Los_Angeles')::date - make_interval(years => s.min_age))::date;
