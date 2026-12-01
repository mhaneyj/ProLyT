-- Game-Fit Loomis age-group teams for the Registrations page (names must start with Youth / Middle / High School).
insert into teams (org_id, name, level)
select o.id, v.name, v.level from orgs o
cross join (values ('Youth (7–10)', 'youth'), ('Middle (11–13)', 'middle_school'), ('High School (14+)', null)) as v(name, level)
where o.slug = 'gamefit-loomis'
  and not exists (select 1 from teams t where t.org_id = o.id and lower(t.name) like lower(split_part(v.name, ' ', 1)) || '%');
