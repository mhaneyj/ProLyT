-- Game-Fit Loomis training locations: Sierra College football field on Tuesdays and Thursdays, and Lem's class at
-- Bayside Church in Granite Bay on Wednesdays. CrossFit Anywhere is off the list for now (hidden, not deleted, so past
-- sessions keep their history and it can come back).
update program_locations l set active = false
from orgs o where o.id = l.org_id and o.slug = 'gamefit-loomis' and l.name = 'CrossFit Anywhere';

update program_locations l set weekdays = array[2, 4]::smallint[], active = true, sort = 0
from orgs o where o.id = l.org_id and o.slug = 'gamefit-loomis' and l.name = 'Sierra College football field';

insert into program_locations (org_id, name, kind, address, weekdays, notes, sort)
select o.id, 'Sierra College football field', 'field', '5000 Rocklin Rd, Rocklin, CA 95677', array[2, 4]::smallint[], null, 0
from orgs o where o.slug = 'gamefit-loomis'
  and not exists (select 1 from program_locations l where l.org_id = o.id and l.name = 'Sierra College football field');

insert into program_locations (org_id, name, kind, address, weekdays, notes, sort)
select o.id, 'Bayside Church, Granite Bay', 'field', '8191 Sierra College Blvd, Roseville, CA 95661', array[3]::smallint[], 'Lem''s class, Wednesdays', 1
from orgs o where o.slug = 'gamefit-loomis'
  and not exists (select 1 from program_locations l where l.org_id = o.id and l.name = 'Bayside Church, Granite Bay');
update program_locations l set active = true, weekdays = array[3]::smallint[], sort = 1
from orgs o where o.id = l.org_id and o.slug = 'gamefit-loomis' and l.name = 'Bayside Church, Granite Bay';

-- Upcoming sessions that still say CrossFit Anywhere move to Bayside (the Wednesday class location).
update sessions s set location = 'Bayside Church, Granite Bay'
from orgs o where o.id = s.org_id and o.slug = 'gamefit-loomis' and s.starts_at > now() and s.location ilike '%crossfit%';
