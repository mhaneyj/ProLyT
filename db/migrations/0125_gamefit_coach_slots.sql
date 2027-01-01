-- Coach slots on Game-Fit Loomis's Tuesday and Thursday practices and monthly camps, so coaches can claim shifts.
--   Practices: 2 coaches each for QB, skill, defense and the Trenches, plus 2 for each 7v7 team (10U, 12U, 14U).
--   Camps: 2 coaches each for QB, skill, defense and the Trenches.
-- Lem's Wednesday class gets no slots. A position already set on a session is left as it is. The owner changes any of
-- this on Owner, Coach shifts (0 removes a slot).
insert into session_coach_slots (org_id, session_id, pos, needed)
select s.org_id, s.id, p.pos, 2
from sessions s join orgs o on o.id = s.org_id and o.slug = 'gamefit-loomis'
cross join (values ('qb'), ('skill'), ('defense'), ('trenches'), ('7v7_10u'), ('7v7_12u'), ('7v7_14u')) p (pos)
where s.starts_at > now() and s.canceled_at is null
  and ((s.title = 'Team training' and s.kind = 'group') or (s.title = 'Game-Fit Loomis Camp' and s.kind = 'camp' and p.pos not like '7v7%'))
on conflict (session_id, pos) do nothing;
