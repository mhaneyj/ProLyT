-- The legal entity that runs a program, when the program name is a "doing business as" name.
-- Shown in the terms, waiver, privacy notice and billing terms: "Align to Execute, doing business as Game-Fit Loomis".
alter table orgs add column if not exists legal_name text check (legal_name is null or length(trim(legal_name)) between 2 and 120);
update orgs set legal_name = 'Align to Execute' where slug = 'gamefit-loomis' and legal_name is null;
