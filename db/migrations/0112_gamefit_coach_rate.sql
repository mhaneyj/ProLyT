-- Game-Fit Loomis pays coaches $50 per group session, plus $50 more for coaching a 7v7 team.
-- Only changes the rate if it is still the original default, so an owner's own setting is never overwritten.
update orgs set group_session_rate_cents = 5000 where slug = 'gamefit-loomis' and group_session_rate_cents = 14000;
update orgs set slot_bonus_7v7_cents = 5000 where slug = 'gamefit-loomis' and slot_bonus_7v7_cents = 0;
