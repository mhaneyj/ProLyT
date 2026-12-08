-- Signup sources: where every new account came from, not only those who opened a referral link.
-- source: a tag on the link they first opened (?src=flyer-loomis, or utm_source). referrer_host: the other site that sent them
-- (instagram.com, game-fitloomis.com). org_id: the program address they signed up at.
-- heard_from: a one-tap "How did you hear about ProLyt?" answer, asked once on the family Home, for word of mouth that no link can see.
-- Still nothing personal: tags, host names, ids and one answer from a fixed list.

alter table signups add column if not exists source text check (source is null or source ~ '^[a-z0-9-]{1,40}$');
alter table signups add column if not exists referrer_host text check (referrer_host is null or referrer_host ~ '^[a-z0-9.-]{3,100}$');
alter table signups add column if not exists org_id uuid references orgs (id) on delete set null;
create index if not exists signups_source on signups (source) where source is not null;

create table if not exists heard_from (
  user_id uuid primary key references auth.users (id) on delete cascade,
  answer text not null check (answer in ('friend', 'coach', 'event', 'school', 'social', 'search', 'other', 'skip')),
  at timestamptz not null default now()
);
alter table heard_from enable row level security;
revoke all on heard_from from anon, authenticated;

-- A signed-in person answers for themselves, once. Changing the answer later is allowed.
create or replace function answer_heard_from(p_answer text) returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_answer not in ('friend', 'coach', 'event', 'school', 'social', 'search', 'other', 'skip') then raise exception 'Pick one of the answers'; end if;
  insert into heard_from (user_id, answer) values (auth.uid(), p_answer)
    on conflict (user_id) do update set answer = excluded.answer, at = now();
end $$;
grant execute on function answer_heard_from(text) to authenticated;

create or replace function heard_from_answered() returns boolean
language sql stable security definer set search_path = public, auth as $$
  select exists (select 1 from heard_from where user_id = auth.uid())
$$;
grant execute on function heard_from_answered() to authenticated;

-- Growth summary for ProLyt staff, now with source tags, referring sites, programs and the heard-from answers.
create or replace function admin_growth(p_days int default 30)
returns jsonb language plpgsql stable security definer set search_path = public, auth as $$
declare since timestamptz := now() - make_interval(days => greatest(1, least(p_days, 365)));
begin
  if not is_platform_admin() then raise exception 'ProLyt staff only'; end if;
  return jsonb_build_object(
    'signups', (select count(*) from signups where at >= since),
    'signups_prev', (select count(*) from signups where at >= since - make_interval(days => p_days) and at < since),
    'referred', (select count(*) from signups where at >= since and ref_user is not null),
    'active', (select count(distinct user_id) from activity where at >= since and user_id is not null),
    'athletes', (select count(*) from activity where at >= since and event = 'athlete_added'),
    'by_channel', (select coalesce(jsonb_agg(jsonb_build_object('channel', channel, 'n', n) order by n desc), '[]')
                   from (select channel, count(*) n from signups where at >= since group by channel) c),
    'by_source', (select coalesce(jsonb_agg(jsonb_build_object('source', source, 'n', n) order by n desc), '[]')
                  from (select source, count(*) n from signups where at >= since and source is not null group by source order by n desc limit 20) c),
    'by_referrer', (select coalesce(jsonb_agg(jsonb_build_object('host', referrer_host, 'n', n) order by n desc), '[]')
                    from (select referrer_host, count(*) n from signups where at >= since and referrer_host is not null group by referrer_host order by n desc limit 15) c),
    'by_program', (select coalesce(jsonb_agg(jsonb_build_object('program', coalesce(o.name, 'ProLyt (no program address)'), 'n', n) order by n desc), '[]')
                   from (select org_id, count(*) n from signups where at >= since group by org_id) c left join orgs o on o.id = c.org_id),
    'heard_from', (select coalesce(jsonb_agg(jsonb_build_object('answer', answer, 'n', n) order by n desc), '[]')
                   from (select answer, count(*) n from heard_from where at >= since and answer <> 'skip' group by answer) h),
    'heard_from_asked', (select count(*) from heard_from where at >= since),
    'by_day', (select coalesce(jsonb_agg(jsonb_build_object('day', d, 'n', n) order by d), '[]')
               from (select (at at time zone 'America/Los_Angeles')::date d, count(*) n from signups where at >= since group by 1) x),
    'events', (select coalesce(jsonb_object_agg(event, n), '{}')
               from (select event, count(*) n from activity where at >= since group by event) e),
    'sharers', (select count(distinct user_id) from activity where at >= since and event = 'shared'),
    'link_opens', (select count(*) from activity where at >= since and event = 'link_opened'),
    'top_referrers', (select coalesce(jsonb_agg(jsonb_build_object('who', coalesce(nullif(p.full_name, ''), split_part(u.email, '@', 1)), 'n', n) order by n desc), '[]')
                      from (select ref_user, count(*) n from signups where at >= since and ref_user is not null group by ref_user order by n desc limit 10) r
                      join auth.users u on u.id = r.ref_user left join profiles p on p.id = r.ref_user),
    'event_funnel', (select coalesce(jsonb_agg(row_to_json(f) order by f.starts_on desc), '[]') from (
                      select e.name, e.starts_on,
                        (select count(*) from event_teams t where t.event_id = e.id) teams,
                        (select count(*) from event_roster r where r.event_id = e.id) players,
                        (select count(*) from signups s where s.at >= e.created_at and s.landing like '/join-team/%'
                           and exists (select 1 from event_roster r join guardians g on g.athlete_id = r.athlete_id where r.event_id = e.id and g.user_id = s.user_id)) new_families
                      from events e where e.created_at >= since - interval '60 days' order by e.starts_on desc limit 10) f)
  );
end $$;
grant execute on function admin_growth(int) to authenticated;
