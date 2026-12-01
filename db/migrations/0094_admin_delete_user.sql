-- ProLyt admins can permanently delete a test or old account that has no money history.
-- Removes the person, the athletes only they guard, and what they wrote. Refuses (changing nothing) when the account
-- is a ProLyt admin, owns a program, or has payments, coach pay, packs, card orders or paid sessions.
create or replace function admin_delete_user(p_user uuid)
returns void language plpgsql security definer set search_path = public, auth as $$
declare r record; v_email text;
begin
  if not is_platform_admin() then raise exception 'ProLyt admins only'; end if;
  if p_user = auth.uid() then raise exception 'You can''t delete yourself'; end if;
  select email into v_email from auth.users where id = p_user;
  if not found then raise exception 'No such account'; end if;
  if exists (select 1 from platform_admins where user_id = p_user) then raise exception 'Remove ProLyt admin first'; end if;
  if exists (select 1 from org_members where user_id = p_user and role = 'owner') then
    raise exception 'This person owns a program. Remove them as owner first'; end if;
  if exists (select 1 from payments pay join memberships m on m.id = pay.membership_id join guardians g on g.athlete_id = m.athlete_id where g.user_id = p_user)
     or exists (select 1 from coach_earnings where coach_id = p_user)
     or exists (select 1 from pack_purchases where buyer = p_user)
     or exists (select 1 from card_orders where user_id = p_user)
     or exists (select 1 from event_card_orders where buyer = p_user)
     or exists (select 1 from session_payments where booked_by = p_user) then
    raise exception 'This account has payment history, so it can''t be deleted. Turn it off instead'; end if;

  -- Athletes only this person guards go with them.
  delete from athletes where id in (
    select g.athlete_id from guardians g where g.user_id = p_user
      and not exists (select 1 from guardians g2 where g2.athlete_id = g.athlete_id and g2.user_id <> p_user));

  -- Everything else that points at the account: blank "who did it" columns, remove rows that belong to them.
  for r in
    select c.conrelid::regclass::text tbl, a.attname col, a.attnotnull nn
    from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
    where c.contype = 'f' and c.confrelid = 'auth.users'::regclass and c.confdeltype in ('a', 'r')
  loop
    if r.nn then execute format('delete from %s where %I = $1', r.tbl, r.col) using p_user;
    else execute format('update %s set %I = null where %I = $1', r.tbl, r.col, r.col) using p_user;
    end if;
  end loop;

  delete from auth.users where id = p_user;
  insert into audit_log (actor, action, target, detail) values (auth.uid(), 'delete_user', p_user::text, jsonb_build_object('email', v_email));
exception when foreign_key_violation then
  raise exception 'This account has records that can''t be removed, so it can''t be deleted. Turn it off instead';
end $$;
revoke execute on function admin_delete_user(uuid) from public, anon;
grant execute on function admin_delete_user(uuid) to authenticated;
