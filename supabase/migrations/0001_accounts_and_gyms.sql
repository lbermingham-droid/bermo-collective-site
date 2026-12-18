-- BERMO Tracker: accounts, personal data and gyms.
-- Run ONLY in the Supabase project named bermo-tracker (see tracker/CLAUDE.md,
-- "Supabase safety"). Never in the CRM project.
--
-- Shape:
--   profiles            one row per signed-in person
--   user_docs           a person's own log, split into small documents
--                       (one per day, one per settings block). Owner only.
--                       Coaches can NEVER read these: food, body weight,
--                       health notes and cycle data live here.
--   gyms                one row per gym (the tenant)
--   gym_memberships     who belongs to a gym and as what (owner/coach/member)
--   gym_docs            the coach hub, split into small documents
--                       (member, workout, plan day, member-day log)
--   gym_member_links    ties a roster entry to a signed-in person
--   gym_invites         join codes
--   gym_join_failures   wrong-code attempts, for rate limiting
--
-- Every table has row level security. The browser only ever holds the
-- anon key; nothing here needs or uses the service_role key.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- tables
create table public.profiles (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 60),
  created_at   timestamptz not null default now()
);

create table public.user_docs (
  user_id    uuid not null references auth.users(id) on delete cascade,
  kind       text not null check (kind in ('day','meta')),
  key        text not null check (char_length(key) between 1 and 80),
  data       jsonb not null default '{}'::jsonb,
  schema     int not null default 3,
  rev        bigint not null default 1,
  deleted    boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, key),
  constraint user_docs_size check (octet_length(data::text) <= 600000)
);
create index user_docs_pull on public.user_docs (user_id, updated_at);

create table public.gyms (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  theme       text not null default 'cobalt' check (char_length(theme) <= 40),
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  archived_at timestamptz
);

create table public.gym_memberships (
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       text not null check (role in ('owner','coach','member')),
  created_at timestamptz not null default now(),
  primary key (gym_id, user_id)
);
create index gym_memberships_user on public.gym_memberships (user_id);

create table public.gym_docs (
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  kind       text not null check (kind in ('member','workout','plan','mday')),
  key        text not null check (char_length(key) between 1 and 80),
  member_id  text,           -- set by trigger for 'member' and 'mday'
  data       jsonb not null default '{}'::jsonb,
  rev        bigint not null default 1,
  deleted    boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (gym_id, kind, key),
  constraint gym_docs_size check (octet_length(data::text) <= 200000)
);
create index gym_docs_pull on public.gym_docs (gym_id, updated_at);
create index gym_docs_member on public.gym_docs (gym_id, member_id);

create table public.gym_member_links (
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  member_id  text not null check (char_length(member_id) between 1 and 40),
  user_id    uuid references auth.users(id) on delete set null,
  claim_code text unique,
  created_at timestamptz not null default now(),
  primary key (gym_id, member_id)
);
create unique index gym_member_links_user on public.gym_member_links (gym_id, user_id) where user_id is not null;

create table public.gym_invites (
  code       text primary key,
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  role       text not null check (role in ('coach','member')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  max_uses   int not null default 200 check (max_uses between 1 and 5000),
  uses       int not null default 0,
  revoked    boolean not null default false
);
create index gym_invites_gym on public.gym_invites (gym_id);

create table public.gym_join_failures (
  user_id uuid not null,
  at      timestamptz not null default now()
);
create index gym_join_failures_user on public.gym_join_failures (user_id, at);

-- ------------------------------------------------------- helper functions
-- SECURITY DEFINER so policies can ask "what is my role" without the
-- policy on gym_memberships recursing into itself.
create function public.gym_role(p_gym uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.role from public.gym_memberships m
  join public.gyms g on g.id = m.gym_id
  where m.gym_id = p_gym and m.user_id = auth.uid() and g.archived_at is null
$$;

create function public.is_gym_staff(p_gym uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.gym_role(p_gym) in ('owner','coach'), false)
$$;

create function public.my_gym_member_id(p_gym uuid) returns text
language sql stable security definer set search_path = '' as $$
  select l.member_id from public.gym_member_links l
  where l.gym_id = p_gym and l.user_id = auth.uid()
$$;

-- Unambiguous code alphabet (no 0/O, 1/I/L).
create function public._code(p_len int) returns text
language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  bytes bytea := extensions.gen_random_bytes(p_len);
  out text := '';
begin
  for i in 0 .. p_len - 1 loop
    out := out || substr(alphabet, 1 + (get_byte(bytes, i) % length(alphabet)), 1);
  end loop;
  return out;
end $$;

-- ------------------------------------------------------------- triggers
create function public._touch_user_doc() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end $$;
create trigger user_docs_touch before insert or update on public.user_docs
  for each row execute function public._touch_user_doc();

create function public._touch_gym_doc() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  new.updated_by := auth.uid();
  new.member_id := case new.kind
    when 'member' then new.key
    when 'mday'   then split_part(new.key, '|', 1)
    else null end;
  return new;
end $$;
create trigger gym_docs_touch before insert or update on public.gym_docs
  for each row execute function public._touch_gym_doc();

-- --------------------------------------------------- row level security
alter table public.profiles          enable row level security;
alter table public.user_docs         enable row level security;
alter table public.gyms              enable row level security;
alter table public.gym_memberships   enable row level security;
alter table public.gym_docs          enable row level security;
alter table public.gym_member_links  enable row level security;
alter table public.gym_invites       enable row level security;
alter table public.gym_join_failures enable row level security;

-- Signed-out visitors get nothing at all.
revoke all on all tables in schema public from anon;
revoke all on all tables in schema public from authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.user_docs to authenticated;
grant select, update on public.gyms to authenticated;
grant select on public.gym_memberships to authenticated;
grant select, insert, update on public.gym_docs to authenticated;
grant select on public.gym_member_links to authenticated;
grant select, update on public.gym_invites to authenticated;
-- gym_join_failures: no grants. Only the SECURITY DEFINER functions touch it.

-- profiles: your own row. Staff of a gym you belong to can see your name.
create policy profiles_self_select on public.profiles for select to authenticated
  using (user_id = auth.uid()
         or exists (select 1 from public.gym_memberships m
                    where m.user_id = profiles.user_id and public.is_gym_staff(m.gym_id)));
create policy profiles_self_insert on public.profiles for insert to authenticated
  with check (user_id = auth.uid());
create policy profiles_self_update on public.profiles for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- user_docs: owner only. There is deliberately no coach or gym policy.
create policy user_docs_owner on public.user_docs for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- gyms: visible to people in the gym; only the owner renames or archives.
create policy gyms_member_select on public.gyms for select to authenticated
  using (exists (select 1 from public.gym_memberships m
                 where m.gym_id = gyms.id and m.user_id = auth.uid()));
create policy gyms_owner_update on public.gyms for update to authenticated
  using (public.gym_role(id) = 'owner') with check (public.gym_role(id) = 'owner');

-- memberships: you see your own; staff see the whole gym. Changes go
-- through the functions below, never straight into the table.
create policy memberships_select on public.gym_memberships for select to authenticated
  using (user_id = auth.uid() or public.is_gym_staff(gym_id));

-- gym_docs: staff read and write everything in their gym. A member reads
-- the class plan, the saved workouts, and their OWN roster entry and log.
create policy gym_docs_select on public.gym_docs for select to authenticated
  using (
    public.is_gym_staff(gym_id)
    or (public.gym_role(gym_id) = 'member' and (
          kind in ('plan','workout')
          or (kind in ('member','mday') and member_id = public.my_gym_member_id(gym_id))
       ))
  );
create policy gym_docs_staff_insert on public.gym_docs for insert to authenticated
  with check (public.is_gym_staff(gym_id));
create policy gym_docs_staff_update on public.gym_docs for update to authenticated
  using (public.is_gym_staff(gym_id)) with check (public.is_gym_staff(gym_id));

-- links: staff see all (without relying on the claim code staying secret
-- from other staff); a member sees only their own link.
create policy links_select on public.gym_member_links for select to authenticated
  using (public.is_gym_staff(gym_id) or user_id = auth.uid());

-- invites: staff can list and revoke their gym's codes.
create policy invites_staff_select on public.gym_invites for select to authenticated
  using (public.is_gym_staff(gym_id));
create policy invites_staff_update on public.gym_invites for update to authenticated
  using (public.is_gym_staff(gym_id)) with check (public.is_gym_staff(gym_id));

-- -------------------------------------------------------- sync functions
-- Push a batch of a person's own documents. SECURITY INVOKER: row level
-- security still applies. A document only overwrites the server copy when
-- the caller last saw the same revision; otherwise the server copy comes
-- back and the app merges (nothing is silently lost).
create function public.push_user_docs(p_docs jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := auth.uid();
  d jsonb; r public.user_docs; res jsonb := '[]'::jsonb; n int;
  v_schema int;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if jsonb_typeof(p_docs) <> 'array' or jsonb_array_length(p_docs) > 200 then
    raise exception 'bad batch';
  end if;
  for d in select * from jsonb_array_elements(p_docs) loop
    v_schema := coalesce((d->>'schema')::int, 3);
    select * into r from public.user_docs
      where user_id = uid and kind = d->>'kind' and key = d->>'key' for update;
    if not found then
      insert into public.user_docs (user_id, kind, key, data, schema, deleted)
        values (uid, d->>'kind', d->>'key', coalesce(d->'data','{}'::jsonb), v_schema, coalesce((d->>'deleted')::boolean, false))
        on conflict do nothing;
      get diagnostics n = row_count;
      select * into r from public.user_docs where user_id = uid and kind = d->>'kind' and key = d->>'key';
      if n = 1 then
        res := res || jsonb_build_object('kind', r.kind, 'key', r.key, 'rev', r.rev, 'ok', true);
        continue;
      end if;
    elsif r.rev = coalesce((d->>'base_rev')::bigint, 0) and r.schema <= v_schema then
      update public.user_docs
        set data = coalesce(d->'data','{}'::jsonb), schema = v_schema,
            deleted = coalesce((d->>'deleted')::boolean, false), rev = r.rev + 1
        where user_id = uid and kind = r.kind and key = r.key
        returning * into r;
      res := res || jsonb_build_object('kind', r.kind, 'key', r.key, 'rev', r.rev, 'ok', true);
      continue;
    end if;
    res := res || jsonb_build_object('kind', r.kind, 'key', r.key, 'rev', r.rev, 'ok', false,
      'data', r.data, 'deleted', r.deleted, 'schema', r.schema, 'newer_schema', r.schema > v_schema);
  end loop;
  return res;
end $$;

-- Paged, oldest change first. The cursor is inclusive (>=) so a row is
-- never skipped; the app ignores rows whose revision it already has.
create function public.pull_user_docs(p_since timestamptz default null, p_limit int default 500) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'now', clock_timestamp(),
    'docs', coalesce((select jsonb_agg(jsonb_build_object(
        'kind', t.kind, 'key', t.key, 'data', t.data, 'rev', t.rev, 'deleted', t.deleted,
        'schema', t.schema, 'updated_at', t.updated_at) order by t.updated_at, t.kind, t.key)
      from (select * from public.user_docs
            where user_id = auth.uid() and (p_since is null or updated_at >= p_since)
            order by updated_at, kind, key
            limit least(greatest(p_limit, 1), 1000)) t), '[]'::jsonb))
$$;

create function public.push_gym_docs(p_gym uuid, p_docs jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  d jsonb; r public.gym_docs; res jsonb := '[]'::jsonb; n int;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not public.is_gym_staff(p_gym) then raise exception 'not allowed'; end if;
  if jsonb_typeof(p_docs) <> 'array' or jsonb_array_length(p_docs) > 300 then
    raise exception 'bad batch';
  end if;
  for d in select * from jsonb_array_elements(p_docs) loop
    select * into r from public.gym_docs
      where gym_id = p_gym and kind = d->>'kind' and key = d->>'key' for update;
    if not found then
      insert into public.gym_docs (gym_id, kind, key, data, deleted)
        values (p_gym, d->>'kind', d->>'key', coalesce(d->'data','{}'::jsonb), coalesce((d->>'deleted')::boolean, false))
        on conflict do nothing;
      get diagnostics n = row_count;
      select * into r from public.gym_docs where gym_id = p_gym and kind = d->>'kind' and key = d->>'key';
      if n = 1 then
        res := res || jsonb_build_object('kind', r.kind, 'key', r.key, 'rev', r.rev, 'ok', true);
        continue;
      end if;
    elsif r.rev = coalesce((d->>'base_rev')::bigint, 0) then
      update public.gym_docs
        set data = coalesce(d->'data','{}'::jsonb),
            deleted = coalesce((d->>'deleted')::boolean, false), rev = r.rev + 1
        where gym_id = p_gym and kind = r.kind and key = r.key
        returning * into r;
      res := res || jsonb_build_object('kind', r.kind, 'key', r.key, 'rev', r.rev, 'ok', true);
      continue;
    end if;
    res := res || jsonb_build_object('kind', r.kind, 'key', r.key, 'rev', r.rev, 'ok', false,
      'data', r.data, 'deleted', r.deleted);
  end loop;
  return res;
end $$;

create function public.pull_gym_docs(p_gym uuid, p_since timestamptz default null, p_limit int default 500) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'now', clock_timestamp(),
    'docs', coalesce((select jsonb_agg(jsonb_build_object(
        'kind', t.kind, 'key', t.key, 'data', t.data, 'rev', t.rev, 'deleted', t.deleted,
        'updated_at', t.updated_at) order by t.updated_at, t.kind, t.key)
      from (select * from public.gym_docs
            where gym_id = p_gym and (p_since is null or updated_at >= p_since)
            order by updated_at, kind, key
            limit least(greatest(p_limit, 1), 1000)) t), '[]'::jsonb))
$$;

-- ------------------------------------------------------- gym management
-- Everything I belong to, in one call (used right after sign-in).
create function public.my_gyms() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', g.id, 'name', g.name, 'theme', g.theme, 'role', m.role,
      'member_id', (select l.member_id from public.gym_member_links l
                    where l.gym_id = g.id and l.user_id = auth.uid())
    ) order by m.created_at), '[]'::jsonb)
  from public.gym_memberships m join public.gyms g on g.id = m.gym_id
  where m.user_id = auth.uid() and g.archived_at is null
$$;

create function public.create_gym(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); gid uuid;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if (select count(*) from public.gyms where created_by = uid and archived_at is null) >= 5 then
    raise exception 'gym limit reached';
  end if;
  insert into public.gyms (name, created_by) values (btrim(p_name), uid) returning id into gid;
  insert into public.gym_memberships (gym_id, user_id, role) values (gid, uid, 'owner');
  return gid;
end $$;

-- A join code. Staff can invite members; only the owner can invite coaches.
create function public.create_invite(p_gym uuid, p_role text default 'member', p_days int default 14, p_max_uses int default 200) returns text
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v_role text := public.gym_role(p_gym); v_code text;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if v_role is null or v_role not in ('owner','coach') then raise exception 'not allowed'; end if;
  if p_role not in ('coach','member') then raise exception 'bad role'; end if;
  if p_role = 'coach' and v_role <> 'owner' then raise exception 'only the owner can invite coaches'; end if;
  v_code := public._code(8);
  insert into public.gym_invites (code, gym_id, role, created_by, expires_at, max_uses)
    values (v_code, p_gym, p_role, uid,
            now() + make_interval(days => least(greatest(p_days, 1), 90)),
            least(greatest(p_max_uses, 1), 5000));
  return v_code;
end $$;

create function public._too_many_failures(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select count(*) >= 10 from public.gym_join_failures
  where user_id = p_uid and at > now() - interval '1 hour'
$$;

-- Join with a gym code. Never raises on a wrong code (a raise would roll
-- back the failure count); it returns ok:false instead.
create function public.join_gym(p_code text, p_name text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid(); inv public.gym_invites; v_code text := upper(regexp_replace(coalesce(p_code,''), '[^A-Za-z0-9]', '', 'g'));
  v_member text; v_existing text; v_name text := left(btrim(coalesce(p_name,'')), 40);
begin
  if uid is null then raise exception 'not signed in'; end if;
  if public._too_many_failures(uid) then return jsonb_build_object('ok', false, 'error', 'too_many_tries'); end if;
  select * into inv from public.gym_invites where code = v_code for update;
  if not found or inv.revoked or inv.expires_at < now() or inv.uses >= inv.max_uses
     or exists (select 1 from public.gyms g where g.id = inv.gym_id and g.archived_at is not null) then
    insert into public.gym_join_failures (user_id) values (uid);
    return jsonb_build_object('ok', false, 'error', 'bad_code');
  end if;
  select role into v_existing from public.gym_memberships where gym_id = inv.gym_id and user_id = uid;
  if v_existing is null then
    insert into public.gym_memberships (gym_id, user_id, role) values (inv.gym_id, uid, inv.role);
    update public.gym_invites set uses = uses + 1 where code = inv.code;
  elsif v_existing = 'member' and inv.role = 'coach' then
    update public.gym_memberships set role = 'coach' where gym_id = inv.gym_id and user_id = uid;
    update public.gym_invites set uses = uses + 1 where code = inv.code;
  end if;
  -- Everyone who joins as a member gets their own roster entry (never an
  -- existing person's: that needs a personal claim code from a coach).
  select member_id into v_member from public.gym_member_links where gym_id = inv.gym_id and user_id = uid;
  if v_member is null and inv.role = 'member' and v_existing is null then
    v_member := 'u' || lower(public._code(9));
    if v_name = '' then
      select left(display_name, 40) into v_name from public.profiles where user_id = uid;
    end if;
    insert into public.gym_docs (gym_id, kind, key, data)
      values (inv.gym_id, 'member', v_member,
              jsonb_build_object('v', jsonb_build_object('id', v_member, 'name', coalesce(nullif(v_name,''), 'New member'), 'since', to_char(now(), 'YYYY-MM-DD'), 'joined', true)));
    insert into public.gym_member_links (gym_id, member_id, user_id) values (inv.gym_id, v_member, uid);
  end if;
  return jsonb_build_object('ok', true, 'gym_id', inv.gym_id,
    'role', (select role from public.gym_memberships where gym_id = inv.gym_id and user_id = uid),
    'member_id', v_member);
end $$;

-- A coach makes a one-person code for an existing roster entry, so the
-- right person gets the right history.
create function public.make_claim_code(p_gym uuid, p_member text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_code text; l public.gym_member_links;
begin
  if not public.is_gym_staff(p_gym) then raise exception 'not allowed'; end if;
  if not exists (select 1 from public.gym_docs where gym_id = p_gym and kind = 'member' and key = p_member and not deleted) then
    raise exception 'no such member';
  end if;
  select * into l from public.gym_member_links where gym_id = p_gym and member_id = p_member for update;
  if found and l.user_id is not null then raise exception 'already linked'; end if;
  v_code := public._code(10);
  insert into public.gym_member_links (gym_id, member_id, claim_code) values (p_gym, p_member, v_code)
    on conflict (gym_id, member_id) do update set claim_code = excluded.claim_code;
  return v_code;
end $$;

create function public.claim_member(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid(); l public.gym_member_links;
  v_code text := upper(regexp_replace(coalesce(p_code,''), '[^A-Za-z0-9]', '', 'g'));
begin
  if uid is null then raise exception 'not signed in'; end if;
  if public._too_many_failures(uid) then return jsonb_build_object('ok', false, 'error', 'too_many_tries'); end if;
  select * into l from public.gym_member_links where claim_code = v_code and user_id is null for update;
  if not found or length(v_code) < 8 then
    insert into public.gym_join_failures (user_id) values (uid);
    return jsonb_build_object('ok', false, 'error', 'bad_code');
  end if;
  if exists (select 1 from public.gym_member_links where gym_id = l.gym_id and user_id = uid) then
    return jsonb_build_object('ok', false, 'error', 'already_linked');
  end if;
  update public.gym_member_links set user_id = uid, claim_code = null where gym_id = l.gym_id and member_id = l.member_id;
  insert into public.gym_memberships (gym_id, user_id, role) values (l.gym_id, uid, 'member') on conflict do nothing;
  return jsonb_build_object('ok', true, 'gym_id', l.gym_id, 'member_id', l.member_id);
end $$;

create function public.unlink_member(p_gym uuid, p_member text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_gym_staff(p_gym) then raise exception 'not allowed'; end if;
  delete from public.gym_member_links where gym_id = p_gym and member_id = p_member;
end $$;

-- Owner only. The last owner can never be removed or demoted.
create function public.set_gym_role(p_gym uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_cur text;
begin
  if public.gym_role(p_gym) <> 'owner' or public.gym_role(p_gym) is null then raise exception 'not allowed'; end if;
  if p_role not in ('owner','coach','member','remove') then raise exception 'bad role'; end if;
  select role into v_cur from public.gym_memberships where gym_id = p_gym and user_id = p_user for update;
  if v_cur is null then raise exception 'not in this gym'; end if;
  if v_cur = 'owner' and p_role <> 'owner'
     and (select count(*) from public.gym_memberships where gym_id = p_gym and role = 'owner') <= 1 then
    raise exception 'a gym needs at least one owner';
  end if;
  if p_role = 'remove' then
    delete from public.gym_memberships where gym_id = p_gym and user_id = p_user;
    update public.gym_member_links set user_id = null where gym_id = p_gym and user_id = p_user;
  else
    update public.gym_memberships set role = p_role where gym_id = p_gym and user_id = p_user;
  end if;
end $$;

create function public.leave_gym(p_gym uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v_cur text;
begin
  select role into v_cur from public.gym_memberships where gym_id = p_gym and user_id = uid for update;
  if v_cur is null then return; end if;
  if v_cur = 'owner' and (select count(*) from public.gym_memberships where gym_id = p_gym and role = 'owner') <= 1
     and (select count(*) from public.gym_memberships where gym_id = p_gym) > 1 then
    raise exception 'make someone else an owner first';
  end if;
  delete from public.gym_memberships where gym_id = p_gym and user_id = uid;
  update public.gym_member_links set user_id = null where gym_id = p_gym and user_id = uid;
  if not exists (select 1 from public.gym_memberships where gym_id = p_gym) then
    update public.gyms set archived_at = now() where id = p_gym;
  end if;
end $$;

-- "Delete my account": removes the person and everything that is only
-- theirs. A gym they solely own with other people in it must be handed
-- over first, so one person cannot erase a whole gym's records by leaving.
create function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); g record;
begin
  if uid is null then raise exception 'not signed in'; end if;
  for g in select gym_id from public.gym_memberships where user_id = uid and role = 'owner' loop
    if (select count(*) from public.gym_memberships where gym_id = g.gym_id and role = 'owner') <= 1 then
      if (select count(*) from public.gym_memberships where gym_id = g.gym_id) > 1 then
        raise exception 'make someone else an owner of your gym first';
      end if;
      delete from public.gyms where id = g.gym_id;   -- only they were in it
    end if;
  end loop;
  delete from public.gym_join_failures where user_id = uid;
  delete from auth.users where id = uid;   -- cascades to profile, docs, memberships; links are set null
end $$;

-- ------------------------------------------------------------- grants
revoke execute on all functions in schema public from public;
revoke execute on all functions in schema public from anon;
grant execute on function
  public.gym_role(uuid), public.is_gym_staff(uuid), public.my_gym_member_id(uuid),
  public.push_user_docs(jsonb), public.pull_user_docs(timestamptz, int),
  public.push_gym_docs(uuid, jsonb), public.pull_gym_docs(uuid, timestamptz, int),
  public.my_gyms(), public.create_gym(text), public.create_invite(uuid, text, int, int),
  public.join_gym(text, text), public.make_claim_code(uuid, text), public.claim_member(text),
  public.unlink_member(uuid, text), public.set_gym_role(uuid, uuid, text),
  public.leave_gym(uuid), public.delete_my_account()
to authenticated;
