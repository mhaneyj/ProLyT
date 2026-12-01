-- A program can take registrations now and start monthly billing on a set date. Registration is charged at checkout; the first monthly payment waits.
alter table orgs add column if not exists billing_starts_on date;
update orgs set billing_starts_on = date '2027-01-01' where slug = 'gamefit-loomis';
