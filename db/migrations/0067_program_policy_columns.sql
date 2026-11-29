-- A program's own commitment policy, shown at registration and accepted by typing "I ACCEPT".
-- (The consent value is added here and used by the next migration, which is how Postgres wants it.)
alter table orgs add column if not exists commitment_title text check (commitment_title is null or length(commitment_title) <= 80);
alter table orgs add column if not exists commitment_text text check (commitment_text is null or length(commitment_text) <= 4000);
alter table orgs add column if not exists packet_url text check (packet_url is null or packet_url ~ '^/docs/[a-z0-9._-]+\.pdf$');
alter type consent_kind add value if not exists 'commitment';
