-- Every version of a program's commitment text is kept, so we can always show what a family accepted.
create table if not exists program_policy_versions (
  org_id uuid not null references orgs (id) on delete cascade,
  version text not null,
  title text not null,
  body text not null,
  created_at timestamptz not null default now(),
  primary key (org_id, version)
);
alter table program_policy_versions enable row level security;
drop policy if exists policy_versions_read on program_policy_versions;
create policy policy_versions_read on program_policy_versions for select using (has_perm(org_id, 'roster.manage') or exists (
  select 1 from consents c where c.org_id = program_policy_versions.org_id and c.version = program_policy_versions.version and c.kind::text = 'commitment' and is_family(c.athlete_id)));
grant select on program_policy_versions to authenticated;

create or replace function policy_version(p_text text) returns text language sql immutable as $$ select 'p-' || left(md5(p_text), 10) $$;

-- The owner sets (or clears, with empty text) the program's commitment policy.
create or replace function set_program_policy(p_org uuid, p_title text, p_text text) returns void
language plpgsql security definer set search_path = public as $$
declare v_text text := nullif(btrim(coalesce(p_text, '')), ''); v_title text := coalesce(nullif(btrim(coalesce(p_title, '')), ''), 'Program commitment');
begin
  if not has_org_role(p_org, array['owner']::member_role[]) then raise exception 'Only the program owner can change this'; end if;
  if v_text is not null and length(v_text) > 4000 then raise exception 'Keep it under 4,000 characters'; end if;
  if length(v_title) > 80 then raise exception 'Keep the title under 80 characters'; end if;
  update orgs set commitment_title = case when v_text is null then null else v_title end, commitment_text = v_text where id = p_org;
  if v_text is not null then
    insert into program_policy_versions (org_id, version, title, body) values (p_org, policy_version(v_text), v_title, v_text) on conflict do nothing;
  end if;
  insert into audit_log (actor, action, target, detail) values (auth.uid(), 'set_program_policy', p_org::text, jsonb_build_object('cleared', v_text is null));
end $$;

-- Records that a parent (or an 18+ athlete) accepted the program's current commitment text for this athlete.
create or replace function accept_program_policy(p_athlete uuid, p_org uuid, p_signer text) returns void
language plpgsql security definer set search_path = public as $$
declare o orgs%rowtype;
begin
  select * into o from orgs where id = p_org;
  if o.commitment_text is null then return; end if;
  if not is_family(p_athlete) then raise exception 'Only the athlete''s family can accept this'; end if;
  if coalesce(length(btrim(p_signer)), 0) < 2 then raise exception 'Type your full name to sign'; end if;
  insert into program_policy_versions (org_id, version, title, body) values (p_org, policy_version(o.commitment_text), coalesce(o.commitment_title, 'Program commitment'), o.commitment_text) on conflict do nothing;
  insert into consents (athlete_id, org_id, guardian_user_id, kind, version, signer_name)
  values (p_athlete, p_org, auth.uid(), 'commitment', policy_version(o.commitment_text), btrim(p_signer));
end $$;
grant execute on function set_program_policy(uuid, text, text), accept_program_policy(uuid, uuid, text) to authenticated;

-- Game-Fit Loomis: the coaches' commitment policy and the enrollment packet PDF.
do $$
declare v_text text := E'At Game-Fit, we do not recruit athletes strictly to field 7v7 teams—we firmly believe that overall player development is the priority. For this reason, our policy states that athletes are not permitted to miss Game-Fit practices or tournaments to attend practices or tournaments for another program or team. We are fully committed to your athlete and their athletic growth, and we ask for that same level of commitment in return.\n\nThank you in advance for your support and commitment. It''s going to be a fun and successful season!\n\nBest regards,\nGame-Fit Coaching Staff\n#teamgamefit';
begin
  update orgs set commitment_title = 'Game-Fit commitment', commitment_text = v_text, packet_url = '/docs/game-fit-enrollment-packet.pdf'
   where slug = 'gamefit-loomis' and commitment_text is null;
  insert into program_policy_versions (org_id, version, title, body)
  select id, policy_version(v_text), 'Game-Fit commitment', v_text from orgs where slug = 'gamefit-loomis' and commitment_text = v_text on conflict do nothing;
end $$;
