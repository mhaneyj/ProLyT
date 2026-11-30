-- Commitment wording: "do not recruit athletes" becomes "do not train athletes". Records the new text as its own version.
update orgs set commitment_text = replace(commitment_text, 'we do not recruit athletes strictly', 'we do not train athletes strictly')
 where slug = 'gamefit-loomis' and commitment_text like '%we do not recruit athletes strictly%';
insert into program_policy_versions (org_id, version, title, body)
select id, policy_version(commitment_text), coalesce(commitment_title, 'Program commitment'), commitment_text from orgs
 where slug = 'gamefit-loomis' and commitment_text is not null on conflict do nothing;
