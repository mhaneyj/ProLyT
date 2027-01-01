-- Game-Fit Loomis Tuesday and Thursday practices run 5:00-6:30 PM. Athletes picked for 7v7 stay for the 7v7 block,
-- 6:30-7:00 PM (the 7v7 coach slots and pay stay on the same session). Only sessions still at the original two hours
-- are changed, so anything the owner already edited is left alone.
update sessions s set ends_at = s.starts_at + interval '90 minutes'
from orgs o
where o.id = s.org_id and o.slug = 'gamefit-loomis' and s.title = 'Team training' and s.kind = 'group'
  and s.starts_at > now() and s.ends_at - s.starts_at = interval '2 hours';
