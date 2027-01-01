-- "Email all families": the owner writes one email and sends it to every active family through the app's email
-- service. Each send is logged, a double tap can't send twice, and at most 5 go out per program per day.
create table if not exists program_emails (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs (id) on delete cascade,
  token uuid not null unique,
  subject text not null check (length(trim(subject)) between 3 and 140),
  body text not null check (length(trim(body)) between 10 and 8000),
  sent_by uuid references auth.users (id),
  recipients int not null default 0,
  delivered int,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists program_emails_org on program_emails (org_id, created_at desc);
alter table program_emails enable row level security;
drop policy if exists program_emails_read on program_emails;
create policy program_emails_read on program_emails for select using (has_perm(org_id, 'billing.manage'));
grant select on program_emails to authenticated;
revoke insert, update, delete on program_emails from authenticated, anon;

-- Who would get it: each active athlete's parents and guardians, plus the athlete's own account once they're 18.
create or replace function email_audience(p_org uuid)
returns table (athlete_id uuid, first_name text, last_name text, grad_year int, emails text[])
language sql stable security definer set search_path = public as $$
  select a.id, a.first_name, a.last_name, a.grad_year,
    coalesce((select array_agg(distinct lower(u.email)) from auth.users u
              where u.email is not null and (u.id in (select g.user_id from guardians g where g.athlete_id = a.id)
                 or (u.id = a.user_id and a.birth_date <= current_date - interval '18 years'))), '{}')
  from program_athletes pa join athletes a on a.id = pa.athlete_id
  where pa.org_id = p_org and pa.status = 'active' and has_perm(p_org, 'billing.manage')
  order by a.last_name, a.first_name;
$$;

-- Start a send: logs it and returns the distinct addresses for the athletes picked. A repeated token returns nothing
-- (the same form submitted twice sends once).
create or replace function begin_program_email(p_org uuid, p_token uuid, p_subject text, p_body text, p_athletes uuid[])
returns table (email_id uuid, email text)
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if not has_perm(p_org, 'billing.manage') then raise exception 'Only the program owner can email all families'; end if;
  if (select count(*) from program_emails where org_id = p_org and created_at > now() - interval '1 day') >= 5 then
    raise exception 'That''s 5 emails today. Send the next one tomorrow.';
  end if;
  insert into program_emails (org_id, token, subject, body, sent_by)
  values (p_org, p_token, trim(p_subject), trim(p_body), auth.uid())
  on conflict (token) do nothing returning id into v;
  if v is null then return; end if;
  return query
    select v, e from (select distinct unnest(au.emails) e from email_audience(p_org) au where au.athlete_id = any(p_athletes)) x;
  update program_emails set recipients = (select count(distinct e) from email_audience(p_org) au, unnest(au.emails) e where au.athlete_id = any(p_athletes)) where id = v;
end $$;

create or replace function finish_program_email(p_id uuid, p_delivered int)
returns void language sql security definer set search_path = public as $$
  update program_emails set delivered = p_delivered, finished_at = now() where id = p_id and finished_at is null;
$$;
revoke execute on function finish_program_email(uuid, int) from public, authenticated, anon;
grant execute on function email_audience(uuid), begin_program_email(uuid, uuid, text, text, uuid[]) to authenticated;
