-- Four launch pieces for programs like Game-Fit Loomis:
--   1. Practice plans: the head coach builds the night in blocks; each coach sees the whole night with their own block marked.
--   2. Mark out + make-up credit: a parent says "can't make it" before a session and gets a same-month make-up.
--   3. Lightning hold: pause a session, then resume or call it off (calling it off gives everyone a make-up).
--   4. Extra sessions: a kid who trains past their plan's weekly sessions is never turned away; the session is
--      recorded for the owner to charge or waive. The first one in 90 days is free, and a make-up credit covers one.

-- Session state used throughout: lightning holds and called-off sessions.
alter table sessions add column if not exists hold_state text check (hold_state is null or hold_state in ('hold', 'resumed', 'called'));
alter table sessions add column if not exists hold_at timestamptz;
alter table sessions add column if not exists canceled_at timestamptz;

-- ───────────── 1. Practice plans ─────────────
create table if not exists practice_plans (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs (id) on delete cascade,
  name text not null check (length(trim(name)) between 2 and 60),
  template boolean not null default false,
  session_id uuid unique references sessions (id) on delete cascade,
  focus text check (focus is null or length(focus) <= 200),
  created_by uuid references auth.users (id),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  check (template = (session_id is null))
);
create index if not exists practice_plans_org on practice_plans (org_id, template);

create table if not exists practice_blocks (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references practice_plans (id) on delete cascade,
  org_id uuid not null references orgs (id) on delete cascade,
  ord int not null check (ord between 0 and 29),
  minutes int not null check (minutes between 1 and 180),
  title text not null check (length(trim(title)) between 2 and 60),
  grp text not null default 'all' check (grp ~ '^[a-z0-9_]{2,20}$'),
  drills text[] not null default '{}' check (cardinality(drills) <= 12),
  focus text check (focus is null or length(focus) <= 200),
  with_prev boolean not null default false, -- runs at the same time as the block above (position stations)
  unique (plan_id, ord)
);

alter table practice_plans enable row level security;
alter table practice_blocks enable row level security;
-- Coaches see published plans; whoever builds plans sees drafts and templates too. Families never see plans.
drop policy if exists practice_plans_read on practice_plans;
create policy practice_plans_read on practice_plans for select
  using (has_perm(org_id, 'sessions.manage_all') or (is_staff(org_id) and published_at is not null));
drop policy if exists practice_blocks_read on practice_blocks;
create policy practice_blocks_read on practice_blocks for select
  using (exists (select 1 from practice_plans p where p.id = plan_id
                 and (has_perm(p.org_id, 'sessions.manage_all') or (is_staff(p.org_id) and p.published_at is not null))));
grant select on practice_plans, practice_blocks to authenticated;
revoke insert, update, delete on practice_plans, practice_blocks from authenticated, anon;

-- Save a plan with its blocks in one call. Blocks: [{minutes, title, grp, drills:[...], focus}], in order.
-- A session plan replaces any plan already on that session. Saving never publishes; publish is its own step.
create or replace function save_practice_plan(p_org uuid, p_plan uuid, p_name text, p_focus text, p_session uuid, p_blocks jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid; b jsonb; i int := 0; s_org uuid;
begin
  if not has_perm(p_org, 'sessions.manage_all') then raise exception 'Only the head coach or owner builds practice plans'; end if;
  if jsonb_typeof(p_blocks) <> 'array' or jsonb_array_length(p_blocks) = 0 then raise exception 'Add at least one block'; end if;
  if jsonb_array_length(p_blocks) > 30 then raise exception 'Up to 30 blocks'; end if;
  if p_session is not null then
    select org_id into s_org from sessions where id = p_session;
    if s_org is distinct from p_org then raise exception 'Unknown session'; end if;
  end if;
  if p_plan is not null then
    select id into v from practice_plans where id = p_plan and org_id = p_org;
    if v is null then raise exception 'Unknown plan'; end if;
    -- Saving a session plan takes it back to a draft, so coaches never see half-finished changes; publish shows them.
    update practice_plans set name = trim(p_name), focus = nullif(trim(coalesce(p_focus, '')), ''), updated_at = now(),
      published_at = null where id = v;
  elsif p_session is not null then
    insert into practice_plans (org_id, name, template, session_id, focus, created_by)
    values (p_org, trim(p_name), false, p_session, nullif(trim(coalesce(p_focus, '')), ''), auth.uid())
    on conflict (session_id) do update set name = excluded.name, focus = excluded.focus, updated_at = now(), published_at = null
    returning id into v;
  else
    insert into practice_plans (org_id, name, template, focus, created_by)
    values (p_org, trim(p_name), true, nullif(trim(coalesce(p_focus, '')), ''), auth.uid()) returning id into v;
  end if;
  delete from practice_blocks where plan_id = v;
  for b in select * from jsonb_array_elements(p_blocks) loop
    insert into practice_blocks (plan_id, org_id, ord, minutes, title, grp, drills, focus, with_prev)
    values (v, p_org, i, (b->>'minutes')::int, trim(b->>'title'), coalesce(nullif(b->>'grp', ''), 'all'),
      coalesce(array(select trim(x) from jsonb_array_elements_text(coalesce(b->'drills', '[]'::jsonb)) x where length(trim(x)) between 2 and 80), '{}'),
      nullif(trim(coalesce(b->>'focus', '')), ''), i > 0 and coalesce((b->>'with_prev')::boolean, false));
    i := i + 1;
  end loop;
  return v;
end $$;

-- Publish a session plan so coaches see it. Returns the session id (for notifying its coaches).
create or replace function publish_practice_plan(p_plan uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare p practice_plans%rowtype;
begin
  select * into p from practice_plans where id = p_plan;
  if not found or not has_perm(p.org_id, 'sessions.manage_all') then raise exception 'Unknown plan'; end if;
  if p.template then raise exception 'Use a template on sessions to publish it'; end if;
  update practice_plans set published_at = now() where id = p_plan;
  return p.session_id;
end $$;

-- Copy a template onto several upcoming sessions and publish them. Replaces the plan already on each.
create or replace function apply_practice_template(p_template uuid, p_sessions uuid[])
returns int language plpgsql security definer set search_path = public as $$
declare t practice_plans%rowtype; sid uuid; v uuid; n int := 0;
begin
  select * into t from practice_plans where id = p_template and template;
  if not found or not has_perm(t.org_id, 'sessions.manage_all') then raise exception 'Unknown template'; end if;
  foreach sid in array coalesce(p_sessions, '{}') loop
    if not exists (select 1 from sessions where id = sid and org_id = t.org_id and ends_at > now()) then continue; end if;
    insert into practice_plans (org_id, name, template, session_id, focus, created_by, published_at)
    values (t.org_id, t.name, false, sid, t.focus, auth.uid(), now())
    on conflict (session_id) do update set name = excluded.name, focus = excluded.focus, updated_at = now(), published_at = now()
    returning id into v;
    delete from practice_blocks where plan_id = v;
    insert into practice_blocks (plan_id, org_id, ord, minutes, title, grp, drills, focus, with_prev)
    select v, org_id, ord, minutes, title, grp, drills, focus, with_prev from practice_blocks where plan_id = t.id;
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function delete_practice_plan(p_plan uuid)
returns void language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  select org_id into o from practice_plans where id = p_plan;
  if o is null or not has_perm(o, 'sessions.manage_all') then raise exception 'Unknown plan'; end if;
  delete from practice_plans where id = p_plan;
end $$;

-- ───────────── 2. Mark out + make-up credits ─────────────
-- Marking out gives the spot back (so the waitlist can use it) and leaves a note the coaches see.
create table if not exists session_outs (
  session_id uuid not null references sessions (id) on delete cascade,
  athlete_id uuid not null references athletes (id) on delete cascade,
  org_id uuid not null references orgs (id) on delete cascade,
  reason text check (reason is null or length(reason) <= 120),
  marked_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  primary key (session_id, athlete_id)
);
alter table session_outs enable row level security;
drop policy if exists session_outs_read on session_outs;
create policy session_outs_read on session_outs for select using (is_family(athlete_id) or is_staff(org_id));
grant select on session_outs to authenticated;
revoke insert, update, delete on session_outs from authenticated, anon;

create table if not exists makeup_credits (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs (id) on delete cascade,
  athlete_id uuid not null references athletes (id) on delete cascade,
  source_session uuid references sessions (id) on delete set null,
  reason text not null check (reason in ('marked_out', 'lightning')),
  expires_on date not null,
  used_session uuid references sessions (id) on delete set null,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  unique (athlete_id, source_session)
);
create index if not exists makeup_credits_open on makeup_credits (athlete_id, org_id, expires_on) where used_at is null;
alter table makeup_credits enable row level security;
drop policy if exists makeup_credits_read on makeup_credits;
create policy makeup_credits_read on makeup_credits for select using (is_family(athlete_id) or is_staff(org_id));
grant select on makeup_credits to authenticated;
revoke insert, update, delete on makeup_credits from authenticated, anon;

-- Last day of the session's month, Pacific time. Make-ups don't roll into next month.
create or replace function month_end_pt(p_at timestamptz) returns date language sql immutable as $$
  select ((date_trunc('month', p_at at time zone 'America/Los_Angeles') + interval '1 month')::date - 1);
$$;

-- Called-off sessions don't count toward the plan's weekly sessions.
create or replace function plan_sessions_booked(p_athlete uuid, p_org uuid, p_at timestamptz) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from session_athletes sa join sessions s on s.id = sa.session_id
  where sa.athlete_id = p_athlete and s.org_id = p_org and s.kind = 'group' and coalesce(s.price_cents, 0) = 0
    and s.canceled_at is null and week_start(s.starts_at) = week_start(p_at);
$$;

-- A parent marks their athlete out before the session starts: the booking is released and a note is left for the
-- coaches. Returns true when a make-up credit was given (the athlete is on a plan with weekly sessions).
create or replace function mark_out(p_session uuid, p_athlete uuid, p_reason text)
returns boolean language plpgsql security definer set search_path = public as $$
declare s sessions%rowtype; pl record;
begin
  if not is_guardian(p_athlete) then raise exception 'Only a parent or guardian can mark an athlete out'; end if;
  select * into s from sessions where id = p_session for update;
  if not found then raise exception 'Unknown session'; end if;
  if s.starts_at <= now() then raise exception 'This session has already started. Tell your coach directly.'; end if;
  if s.canceled_at is not null then raise exception 'This session was called off'; end if;
  if coalesce(s.price_cents, 0) > 0 then raise exception 'To cancel a paid session, contact your coach'; end if;
  delete from session_athletes where session_id = p_session and athlete_id = p_athlete;
  if not found then raise exception 'Your athlete isn''t booked in this session'; end if;
  insert into session_outs (session_id, athlete_id, org_id, reason, marked_by)
  values (p_session, p_athlete, s.org_id, nullif(left(trim(coalesce(p_reason, '')), 120), ''), auth.uid())
  on conflict (session_id, athlete_id) do update set reason = excluded.reason, marked_by = excluded.marked_by, created_at = now();
  select * into pl from athlete_plan(p_athlete, s.org_id);
  if s.kind = 'group' and pl.per_week is not null then
    insert into makeup_credits (org_id, athlete_id, source_session, reason, expires_on)
    values (s.org_id, p_athlete, p_session, 'marked_out', month_end_pt(s.starts_at))
    on conflict (athlete_id, source_session) do nothing;
    return true;
  end if;
  return false;
end $$;

-- Changed their mind before the start: back in, if the spot is still open. The unused credit goes away.
create or replace function undo_mark_out(p_session uuid, p_athlete uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s sessions%rowtype; n int; held int;
begin
  if not is_guardian(p_athlete) then raise exception 'Only a parent or guardian can do that'; end if;
  select * into s from sessions where id = p_session for update;
  if not found then raise exception 'Unknown session'; end if;
  if s.starts_at <= now() then raise exception 'This session has already started'; end if;
  if not exists (select 1 from session_outs where session_id = p_session and athlete_id = p_athlete) then return; end if;
  if exists (select 1 from makeup_credits where source_session = p_session and athlete_id = p_athlete and used_at is not null) then
    raise exception 'The make-up for this session was already used';
  end if;
  select count(*) into n from session_athletes where session_id = p_session;
  select count(*) into held from session_waitlist where session_id = p_session and status = 'offered' and offer_expires_at > now();
  if s.capacity is not null and n + held >= s.capacity then raise exception 'That spot was taken. Book another session this week.'; end if;
  insert into session_athletes (session_id, athlete_id) values (p_session, p_athlete) on conflict do nothing;
  delete from session_outs where session_id = p_session and athlete_id = p_athlete;
  delete from makeup_credits where source_session = p_session and athlete_id = p_athlete and used_at is null;
end $$;

-- ───────────── 3. Lightning hold ─────────────

-- p_action: 'hold' (pause), 'resume', or 'call' (called off; everyone booked gets a make-up).
-- Works from an hour before the start to two hours after the end. Returns how many make-ups were given.
create or replace function lightning_hold(p_session uuid, p_action text)
returns int language plpgsql security definer set search_path = public as $$
declare s sessions%rowtype; n int := 0;
begin
  select * into s from sessions where id = p_session;
  if not found or not is_staff(s.org_id) then raise exception 'Coaches only'; end if;
  if now() < s.starts_at - interval '1 hour' or now() > s.ends_at + interval '2 hours' then
    raise exception 'A lightning hold works from an hour before the session to two hours after';
  end if;
  if s.canceled_at is not null then raise exception 'This session was already called off'; end if;
  if p_action = 'hold' then
    update sessions set hold_state = 'hold', hold_at = now() where id = p_session;
  elsif p_action = 'resume' then
    if s.hold_state is distinct from 'hold' then raise exception 'This session isn''t on hold'; end if;
    update sessions set hold_state = 'resumed', hold_at = now() where id = p_session;
  elsif p_action = 'call' then
    update sessions set hold_state = 'called', hold_at = now(), canceled_at = now() where id = p_session;
    -- A called-off session is never an extra session.
    update makeup_credits m set used_session = null, used_at = null
      where m.used_session = p_session and exists (select 1 from extra_session_charges e where e.session_id = p_session and e.athlete_id = m.athlete_id and e.status = 'makeup');
    delete from extra_session_charges where session_id = p_session and status in ('free', 'makeup', 'pending', 'failed');
    insert into makeup_credits (org_id, athlete_id, source_session, reason, expires_on)
    select s.org_id, sa.athlete_id, p_session, 'lightning', greatest(month_end_pt(s.starts_at), (now() at time zone 'America/Los_Angeles')::date + 14)
    from session_athletes sa
    where sa.session_id = p_session and s.kind = 'group'
    on conflict (athlete_id, source_session) do nothing;
    get diagnostics n = row_count;
  else
    raise exception 'Unknown action';
  end if;
  return n;
end $$;

-- ───────────── 4. Extra sessions past the plan ─────────────
create table if not exists extra_session_charges (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs (id) on delete cascade,
  athlete_id uuid not null references athletes (id) on delete cascade,
  session_id uuid not null references sessions (id) on delete cascade,
  amount_cents int not null default 0 check (amount_cents between 0 and 50000),
  status text not null check (status in ('free', 'makeup', 'pending', 'waived', 'charged', 'failed')),
  note text check (note is null or length(note) <= 300),
  stripe_payment_intent text,
  decided_by uuid references auth.users (id),
  decided_at timestamptz,
  notified_at timestamptz,
  created_at timestamptz not null default now(),
  unique (session_id, athlete_id)
);
create index if not exists extra_charges_org on extra_session_charges (org_id, status, created_at desc);
alter table extra_session_charges enable row level security;
drop policy if exists extra_charges_read on extra_session_charges;
create policy extra_charges_read on extra_session_charges for select
  using (is_family(athlete_id) or has_perm(org_id, 'billing.manage'));
grant select on extra_session_charges to authenticated;
revoke insert, update, delete on extra_session_charges from authenticated, anon;

-- When a kid is checked in present: if this is more group sessions this week than their plan includes, record it.
-- Order: a session they already paid for as an extra is skipped; an open make-up credit this month covers it;
-- the first extra in 90 days is free; otherwise it waits for the owner at the program's extra session price.
-- When the check-in is undone or changed, an undecided record is removed and any credit it used is returned.
create or replace function track_extra_session() returns trigger
language plpgsql security definer set search_path = public as $$
declare s sessions%rowtype; o orgs%rowtype; pl record; n int; c uuid; st text; amt int;
begin
  if tg_op in ('UPDATE', 'DELETE') and (tg_op = 'DELETE' or new.status <> 'present') then
    update makeup_credits set used_session = null, used_at = null
      where used_session = old.session_id and athlete_id = old.athlete_id
        and exists (select 1 from extra_session_charges e where e.session_id = old.session_id and e.athlete_id = old.athlete_id and e.status = 'makeup');
    delete from extra_session_charges where session_id = old.session_id and athlete_id = old.athlete_id and status in ('free', 'makeup', 'pending');
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if new.status <> 'present' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'present' then return new; end if;
  -- Showed up after all: an unused mark-out credit for this session goes away.
  delete from makeup_credits where source_session = new.session_id and athlete_id = new.athlete_id and used_at is null and reason = 'marked_out';
  delete from session_outs where session_id = new.session_id and athlete_id = new.athlete_id;
  select * into s from sessions where id = new.session_id;
  if s.kind <> 'group' or coalesce(s.price_cents, 0) > 0 or s.canceled_at is not null then return new; end if;
  select * into pl from athlete_plan(new.athlete_id, s.org_id);
  if pl.per_week is null then return new; end if;
  select count(*) into n from attendance at join sessions x on x.id = at.session_id
    where at.athlete_id = new.athlete_id and at.status = 'present' and x.org_id = s.org_id and x.kind = 'group'
      and coalesce(x.price_cents, 0) = 0 and x.canceled_at is null and week_start(x.starts_at) = week_start(s.starts_at)
      and not exists (select 1 from extra_session_charges e where e.session_id = x.id and e.athlete_id = new.athlete_id);
  -- n counts this week's present sessions that aren't already recorded as extras (check-ins can come in any order).
  if n <= pl.per_week then return new; end if;
  if exists (select 1 from session_payments p where p.session_id = s.id and p.athlete_id = new.athlete_id and p.status = 'paid') then return new; end if;
  select * into o from orgs where id = s.org_id;
  select m.id into c from makeup_credits m left join sessions src on src.id = m.source_session
    where m.athlete_id = new.athlete_id and m.org_id = s.org_id and m.used_at is null and m.source_session is distinct from s.id
      and (s.starts_at at time zone 'America/Los_Angeles')::date <= m.expires_on
      and (src.starts_at is null or (s.starts_at at time zone 'America/Los_Angeles')::date >= date_trunc('month', src.starts_at at time zone 'America/Los_Angeles')::date)
    order by m.expires_on limit 1 for update of m;
  if c is not null then
    update makeup_credits set used_session = s.id, used_at = now() where id = c;
    st := 'makeup'; amt := 0;
  elsif not exists (select 1 from extra_session_charges e where e.athlete_id = new.athlete_id and e.org_id = s.org_id
                    and e.status = 'free' and e.created_at > now() - interval '90 days') then
    st := 'free'; amt := 0;
  elsif o.extra_price_cents is not null then
    st := 'pending'; amt := o.extra_price_cents;
  else
    return new; -- the program hasn't set an extra session price: nothing to charge
  end if;
  insert into extra_session_charges (org_id, athlete_id, session_id, amount_cents, status)
  values (s.org_id, new.athlete_id, s.id, amt, st) on conflict (session_id, athlete_id) do nothing;
  return new;
end $$;
drop trigger if exists attendance_extra_session on attendance;
create trigger attendance_extra_session after insert or update of status or delete on attendance
  for each row execute function track_extra_session();

-- Owner waives an extra session, or re-opens a failed one. Charging happens server-side and is recorded with
-- record_extra_charge (service only), so a card is never charged from the browser.
create or replace function decide_extra_charge(p_id uuid, p_action text, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare e extra_session_charges%rowtype;
begin
  select * into e from extra_session_charges where id = p_id for update;
  if not found or not has_perm(e.org_id, 'billing.manage') then raise exception 'Unknown charge'; end if;
  if p_action = 'waive' then
    if e.status not in ('pending', 'failed') then raise exception 'Only an open charge can be waived'; end if;
    update extra_session_charges set status = 'waived', decided_by = auth.uid(), decided_at = now(),
      note = nullif(left(trim(coalesce(p_note, '')), 300), '') where id = p_id;
  else
    raise exception 'Unknown action';
  end if;
end $$;

create or replace function record_extra_charge(p_id uuid, p_status text, p_intent text, p_note text, p_by uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_status not in ('charged', 'failed') then raise exception 'Unknown status'; end if;
  update extra_session_charges set status = p_status, stripe_payment_intent = coalesce(p_intent, stripe_payment_intent),
    note = coalesce(nullif(left(trim(coalesce(p_note, '')), 300), ''), note), decided_by = p_by, decided_at = now()
  where id = p_id and status in ('pending', 'failed');
end $$;
revoke execute on function record_extra_charge(uuid, text, text, text, uuid) from public, authenticated, anon;

-- Remember the Stripe payment before it's confirmed, so a retry reuses it and a family is never charged twice.
create or replace function attach_extra_intent(p_id uuid, p_intent text)
returns void language sql security definer set search_path = public as $$
  update extra_session_charges set stripe_payment_intent = p_intent where id = p_id and status in ('pending', 'failed') and stripe_payment_intent is null;
$$;
revoke execute on function attach_extra_intent(uuid, text) from public, authenticated, anon;

-- Owner sets the extra session price (Game-Fit: $50, the same as Lem's drop-in).
create or replace function set_extra_price(p_org uuid, p_cents int)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not has_perm(p_org, 'billing.manage') then raise exception 'Owners only'; end if;
  if p_cents is not null and (p_cents < 100 or p_cents > 50000) then raise exception 'Between $1 and $500'; end if;
  update orgs set extra_price_cents = p_cents where id = p_org;
end $$;
update orgs set extra_price_cents = 5000 where slug = 'gamefit-loomis' and extra_price_cents is null;

-- ───────────── Sunday family email ─────────────
alter table nudges drop constraint if exists nudges_kind_check;
alter table nudges add constraint nudges_kind_check check (kind in ('reminder', 'comeback', 'plan_left', 'challenges', 'report', 'missed', 'weekly'));

-- Athletes with something to report this week (Mon–Sun, Pacific) in programs that use the weekly email.
create or replace function due_weekly(p_week date)
returns table (athlete_id uuid, org_id uuid) language sql stable security definer set search_path = public as $$
  select distinct a.athlete_id, s.org_id from attendance a join sessions s on s.id = a.session_id
  where a.status = 'present' and week_start(s.starts_at) = p_week and coalesce((org_features(s.org_id) ->> 'weekly_email')::boolean, true)
  union
  select distinct n.athlete_id, n.org_id from coach_notes n
  where week_start(n.created_at) = p_week and coalesce((org_features(n.org_id) ->> 'weekly_email')::boolean, true);
$$;

-- Everything for one athlete's week. Results come with the prior best so the app can call out personal bests.
create or replace function weekly_digest(p_athlete uuid, p_org uuid, p_week date)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'first', (select first_name from athletes where id = p_athlete),
    'attended', (select count(*) from attendance a join sessions s on s.id = a.session_id
                 where a.athlete_id = p_athlete and s.org_id = p_org and a.status = 'present' and week_start(s.starts_at) = p_week),
    'notes', coalesce((select jsonb_agg(jsonb_build_object('coach', coalesce(nullif(p.full_name, ''), 'Coach'), 'body', n.body, 'focus', n.focus) order by n.created_at)
                       from coach_notes n left join profiles p on p.id = n.coach_id
                       where n.athlete_id = p_athlete and n.org_id = p_org and week_start(n.created_at) = p_week), '[]'),
    'results', coalesce((select jsonb_agg(jsonb_build_object('metric', r.metric, 'value', r.value,
                   'prior_min', (select min(x.value) from results x where x.athlete_id = p_athlete and x.metric = r.metric and x.org_id is not null and x.voided_at is null and x.recorded_at < r.recorded_at),
                   'prior_max', (select max(x.value) from results x where x.athlete_id = p_athlete and x.metric = r.metric and x.org_id is not null and x.voided_at is null and x.recorded_at < r.recorded_at))
                   order by r.recorded_at)
                 from results r where r.athlete_id = p_athlete and r.org_id = p_org and r.voided_at is null and week_start(r.recorded_at) = p_week), '[]'),
    'next', coalesce((select jsonb_agg(jsonb_build_object('title', s.title, 'starts_at', s.starts_at) order by s.starts_at)
                      from session_athletes sa join sessions s on s.id = sa.session_id
                      where sa.athlete_id = p_athlete and s.org_id = p_org and s.canceled_at is null
                        and week_start(s.starts_at) = p_week + 7), '[]'),
    'makeups', (select count(*) from makeup_credits m where m.athlete_id = p_athlete and m.org_id = p_org and m.used_at is null
                and m.expires_on >= (now() at time zone 'America/Los_Angeles')::date)
  );
$$;
revoke execute on function due_weekly(date), weekly_digest(uuid, uuid, date) from public, authenticated, anon;

grant execute on function save_practice_plan(uuid, uuid, text, text, uuid, jsonb), publish_practice_plan(uuid), apply_practice_template(uuid, uuid[]),
  delete_practice_plan(uuid), mark_out(uuid, uuid, text), undo_mark_out(uuid, uuid), lightning_hold(uuid, text),
  decide_extra_charge(uuid, text, text), set_extra_price(uuid, int), month_end_pt(timestamptz) to authenticated;

-- The owner's Extra sessions screen, with each athlete's plan (athlete_plan is internal).
create or replace function extra_charge_board(p_org uuid)
returns table (id uuid, first text, last text, title text, starts_at timestamptz, status text, amount_cents int, note text, plan text, per_week int)
language sql stable security definer set search_path = public as $$
  select e.id, a.first_name, a.last_name, s.title, s.starts_at, e.status, e.amount_cents, e.note, pl.plan, pl.per_week
  from extra_session_charges e join athletes a on a.id = e.athlete_id join sessions s on s.id = e.session_id
  left join lateral (select * from athlete_plan(e.athlete_id, e.org_id)) pl on true
  where e.org_id = p_org and has_perm(p_org, 'billing.manage')
    and (e.status in ('pending', 'failed') or e.created_at > now() - interval '45 days')
  order by (e.status in ('pending', 'failed')) desc, s.starts_at desc limit 200;
$$;
grant execute on function extra_charge_board(uuid) to authenticated;
