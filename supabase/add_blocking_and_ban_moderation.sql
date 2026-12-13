-- KitapLab: kullanici engelleme + guclendirilmis ban sistemi
-- Tekrar calistirilabilir (idempotent). Mevcut tablolarin SELECT politikalarina dokunmaz.
--
-- Icerik:
--   1) Yardimci fonksiyonlar (admin mi, su an banli mi, engel var mi)
--   2) user_blocks tablosu + kurallar (adminler engellenemez)
--   3) Engel tetikleyicileri: takip, yorum (kitap/bolum, pano, alinti), bildirim
--   4) Ban alanlari (sebep, sure, kim, icerik gizleme) + koruma tetikleyicisi
--   5) Ban gecmisi (user_bans)
--   6) Banli kullanicinin veritabanina yazmasini engelleyen tetikleyici
--   7) RPC'ler: gizlenecek kullanicilar, giris ekrani ban bilgisi, admin listeleri

begin;

------------------------------------------------------------------------------
-- 4a) Ban alanlari (fonksiyonlarin derlenmesi icin once kolonlar)
------------------------------------------------------------------------------
alter table public.profiles add column if not exists ban_reason text;
alter table public.profiles add column if not exists banned_until timestamptz;
alter table public.profiles add column if not exists banned_at timestamptz;
alter table public.profiles add column if not exists banned_by uuid;
alter table public.profiles add column if not exists content_hidden boolean not null default false;

comment on column public.profiles.banned_until is 'Ban bitisi. NULL = kalici (is_banned true iken). Suresi dolan ban otomatik olarak etkisiz sayilir.';
comment on column public.profiles.content_hidden is 'Admin banlarken "iceriklerini gizle" secerse true. Yorum/pano/alinti herkesten gizlenir.';

-- Uyari sayimi icin tarih kolonu (yoksa eklenir; mevcut satirlara simdiki zaman yazilir)
do $$
begin
  if to_regclass('public.warnings') is not null then
    execute 'alter table public.warnings add column if not exists created_at timestamptz not null default now()';
  end if;
end $$;

-- user_blocks tablosu (fonksiyonlar bunu kullandigi icin once olusturulur)
create table if not exists public.user_blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint user_blocks_not_self check (blocker_id <> blocked_id)
);
create index if not exists user_blocks_blocked_id_idx on public.user_blocks (blocked_id);


------------------------------------------------------------------------------
-- 1) Yardimci fonksiyonlar
------------------------------------------------------------------------------

-- Verilen kullanici (profil id) admin mi? (announcement_admins e-posta listesi)
create or replace function public.is_profile_admin(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1
    from public.profiles p
    join public.announcement_admins a on lower(a.user_email) = lower(p.email)
    where p.id = p_user_id
  );
$$;

-- Kullanici su an banli mi? Sureli banin suresi dolmussa banli sayilmaz.
create or replace function public.is_user_currently_banned(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = p_user_id
      and coalesce(p.is_banned, false) = true
      and (p.banned_until is null or p.banned_until > now())
  );
$$;

-- p_blocker, p_blocked kullanicisini engellemis mi?
create or replace function public.has_blocked(p_blocker uuid, p_blocked uuid)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select p_blocker is not null and p_blocked is not null and exists (
    select 1 from public.user_blocks b
    where b.blocker_id = p_blocker and b.blocked_id = p_blocked
  );
$$;

------------------------------------------------------------------------------
-- 2) user_blocks
------------------------------------------------------------------------------
alter table public.user_blocks enable row level security;

drop policy if exists user_blocks_select_own on public.user_blocks;
create policy user_blocks_select_own
on public.user_blocks for select to authenticated
using (blocker_id = auth.uid());

drop policy if exists user_blocks_insert_own on public.user_blocks;
create policy user_blocks_insert_own
on public.user_blocks for insert to authenticated
with check (blocker_id = auth.uid() and not public.is_profile_admin(blocked_id));

drop policy if exists user_blocks_delete_own on public.user_blocks;
create policy user_blocks_delete_own
on public.user_blocks for delete to authenticated
using (blocker_id = auth.uid());

grant select, insert, delete on public.user_blocks to authenticated;

-- Engelleyince aradaki takip iliskisi iki yonlu silinir
create or replace function public.after_user_block_cleanup()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if to_regclass('public.author_follows') is not null then
    delete from public.author_follows
    where (follower_id = new.blocker_id and followed_id = new.blocked_id)
       or (follower_id = new.blocked_id and followed_id = new.blocker_id);
  end if;
  return new;
end;
$$;

drop trigger if exists after_user_block_cleanup_trigger on public.user_blocks;
create trigger after_user_block_cleanup_trigger
after insert on public.user_blocks
for each row execute function public.after_user_block_cleanup();

------------------------------------------------------------------------------
-- 3) Engel tetikleyicileri
------------------------------------------------------------------------------

-- Takip: aralarinda herhangi bir yonde engel varsa takip edilemez
create or replace function public.reject_blocked_follow()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if public.has_blocked(new.followed_id, new.follower_id)
     or public.has_blocked(new.follower_id, new.followed_id) then
    raise exception 'blocked_user: Bu kullaniciyi takip edemezsin.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

do $$
begin
  if to_regclass('public.author_follows') is not null then
    execute 'drop trigger if exists reject_blocked_follow_trigger on public.author_follows';
    execute 'create trigger reject_blocked_follow_trigger before insert on public.author_follows for each row execute function public.reject_blocked_follow()';
  end if;
end $$;

-- Kitap/bolum yorumu: kitap sahibi (ve kabul edilmis ortak yazar) ya da
-- yanit verilen yorumun sahibi yorumcuyu engellemisse yorum yazilamaz
create or replace function public.reject_blocked_book_comment()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  actor uuid := coalesce(new.user_id, auth.uid());
  owner_id uuid;
  co_id uuid;
  co_status text;
  parent_author uuid;
begin
  if actor is null then return new; end if;

  if new.book_id is not null then
    select b.user_id, b.co_author_id, b.co_author_status
      into owner_id, co_id, co_status
    from public.books b where b.id = new.book_id;
    if public.has_blocked(owner_id, actor)
       or (co_status = 'accepted' and public.has_blocked(co_id, actor)) then
      raise exception 'blocked_by_owner: Bu kitaba yorum yapamazsin.' using errcode = 'P0001';
    end if;
  end if;

  if new.parent_id is not null then
    select c.user_id into parent_author from public.comments c where c.id = new.parent_id;
    if public.has_blocked(parent_author, actor) then
      raise exception 'blocked_by_owner: Bu yoruma yanit veremezsin.' using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists reject_blocked_book_comment_trigger on public.comments;
create trigger reject_blocked_book_comment_trigger
before insert on public.comments
for each row execute function public.reject_blocked_book_comment();

-- Pano yorumu
create or replace function public.reject_blocked_pano_comment()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  actor uuid := coalesce(new.user_id, auth.uid());
  owner_id uuid;
  owner_email text;
  parent_author uuid;
begin
  if actor is null then return new; end if;

  select p.user_id, p.user_email into owner_id, owner_email from public.panolar p where p.id = new.pano_id;
  if owner_id is null and owner_email is not null then
    select pr.id into owner_id from public.profiles pr where lower(pr.email) = lower(owner_email) limit 1;
  end if;
  if public.has_blocked(owner_id, actor) then
    raise exception 'blocked_by_owner: Bu panoya yorum yapamazsin.' using errcode = 'P0001';
  end if;

  if new.parent_id is not null then
    select pc.user_id into parent_author from public.pano_comments pc where pc.id = new.parent_id;
    if public.has_blocked(parent_author, actor) then
      raise exception 'blocked_by_owner: Bu yoruma yanit veremezsin.' using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$$;

do $$
begin
  if to_regclass('public.pano_comments') is not null then
    execute 'drop trigger if exists reject_blocked_pano_comment_trigger on public.pano_comments';
    execute 'create trigger reject_blocked_pano_comment_trigger before insert on public.pano_comments for each row execute function public.reject_blocked_pano_comment()';
  end if;
end $$;

-- Alinti yorumu
create or replace function public.reject_blocked_quote_comment()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  actor uuid := coalesce(new.user_id, auth.uid());
  owner_id uuid;
  parent_author uuid;
begin
  if actor is null then return new; end if;

  select q.user_id into owner_id from public.book_quotes q where q.id = new.quote_id;
  if public.has_blocked(owner_id, actor) then
    raise exception 'blocked_by_owner: Bu alintiya yorum yapamazsin.' using errcode = 'P0001';
  end if;

  if new.parent_id is not null then
    select qc.user_id into parent_author from public.quote_comments qc where qc.id = new.parent_id;
    if public.has_blocked(parent_author, actor) then
      raise exception 'blocked_by_owner: Bu yoruma yanit veremezsin.' using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$$;

do $$
begin
  if to_regclass('public.quote_comments') is not null then
    execute 'drop trigger if exists reject_blocked_quote_comment_trigger on public.quote_comments';
    execute 'create trigger reject_blocked_quote_comment_trigger before insert on public.quote_comments for each row execute function public.reject_blocked_quote_comment()';
  end if;
end $$;

-- Bildirim: alici, bildirimi tetikleyen kisiyi engellemisse bildirim hic olusmaz
-- (satir yazilmadigi icin push da gitmez)
create or replace function public.skip_blocked_notification()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  recipient_id uuid;
  actor_id uuid;
begin
  if new.recipient_email is null or new.actor_username is null then
    return new;
  end if;
  select p.id into recipient_id from public.profiles p where lower(p.email) = lower(new.recipient_email) limit 1;
  select p.id into actor_id from public.profiles p where p.username = new.actor_username limit 1;
  if public.has_blocked(recipient_id, actor_id) then
    return null;
  end if;
  return new;
end;
$$;

drop trigger if exists skip_blocked_notification_trigger on public.notifications;
create trigger skip_blocked_notification_trigger
before insert on public.notifications
for each row execute function public.skip_blocked_notification();

------------------------------------------------------------------------------
-- 4b) Ban alanlarinin korunmasi
-- Mevcut protect_critical_profile_columns is_banned/role alanlarini korumaya devam eder.
-- Bu tetikleyici yeni moderasyon alanlarini korur: yalnizca admin (kendi oturumuyla)
-- ya da sunucu (service role / dogrudan SQL) degistirebilir.
------------------------------------------------------------------------------
create or replace function public.protect_moderation_profile_columns()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  jwt_role text := coalesce(auth.jwt() ->> 'role', '');
begin
  if jwt_role not in ('authenticated', 'anon') then
    return new; -- service role ya da dogrudan SQL
  end if;
  if public.is_current_user_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.ban_reason := null;
    new.banned_until := null;
    new.banned_at := null;
    new.banned_by := null;
    new.content_hidden := false;
  else
    new.ban_reason := old.ban_reason;
    new.banned_until := old.banned_until;
    new.banned_at := old.banned_at;
    new.banned_by := old.banned_by;
    new.content_hidden := old.content_hidden;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_moderation_profile_columns_trigger on public.profiles;
create trigger protect_moderation_profile_columns_trigger
before insert or update on public.profiles
for each row execute function public.protect_moderation_profile_columns();

------------------------------------------------------------------------------
-- 5) Ban gecmisi
------------------------------------------------------------------------------
create table if not exists public.user_bans (
  id bigint generated by default as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null check (action in ('ban', 'unban')),
  reason text,
  banned_until timestamptz,
  hide_content boolean not null default false,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists user_bans_user_id_idx on public.user_bans (user_id, created_at desc);
alter table public.user_bans enable row level security;
drop policy if exists user_bans_admin_all on public.user_bans;
create policy user_bans_admin_all on public.user_bans for all to authenticated
using (public.is_current_user_admin()) with check (public.is_current_user_admin());
grant select, insert on public.user_bans to authenticated;

------------------------------------------------------------------------------
-- 6) Banli kullanici veritabanina yazamaz (site/uygulama kodu atlatilsa bile)
-- Destek mesaji, sikayet, uyari okundu isareti ve profil haric.
------------------------------------------------------------------------------
create or replace function public.reject_banned_writes()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is not null
     and public.is_user_currently_banned(uid)
     and not public.is_current_user_admin() then
    raise exception 'account_banned: Hesabin yasakli.' using errcode = 'P0001';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'books', 'chapters', 'comments', 'pano_comments', 'quote_comments',
    'panolar', 'book_quotes', 'author_follows', 'follows', 'user_blocks',
    'chapter_votes', 'book_votes', 'pano_votes', 'quote_votes',
    'comment_likes', 'pano_comment_likes', 'quote_comment_likes',
    'event_participants', 'notifications'
  ]
  loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists reject_banned_writes_trigger on public.%I', t);
      execute format(
        'create trigger reject_banned_writes_trigger before insert or update on public.%I for each row execute function public.reject_banned_writes()',
        t
      );
    end if;
  end loop;
end $$;

------------------------------------------------------------------------------
-- 7) RPC'ler
------------------------------------------------------------------------------

-- Ekranda gizlenecek kullanicilar:
--   'blocked' -> benim engellediklerim (yalnizca giris yapmis kullaniciya)
--   'hidden'  -> admin tarafindan icerigi gizlenen banli kullanicilar (herkese)
create or replace function public.get_hidden_users()
returns table (user_id uuid, username text, avatar_url text, kind text, created_at timestamptz)
language sql
stable
security definer
set search_path = public, auth
as $$
  select b.blocked_id, p.username, p.avatar_url, 'blocked'::text, b.created_at
  from public.user_blocks b
  join public.profiles p on p.id = b.blocked_id
  where auth.uid() is not null and b.blocker_id = auth.uid()
  union all
  select p.id, p.username, p.avatar_url, 'hidden'::text, p.banned_at
  from public.profiles p
  where coalesce(p.content_hidden, false) = true;
$$;
revoke all on function public.get_hidden_users() from public;
grant execute on function public.get_hidden_users() to anon, authenticated;

-- Giris ekrani: e-postasi banli olan kullaniciya bitis tarihini gostermek icin.
-- Sebep burada donmez (e-posta bilen herkes sorgulayabilecegi icin); sebep,
-- kullanici oturumdayken atildigi anda kendi profilinden okunur.
create or replace function public.get_ban_notice(p_email text)
returns table (banned boolean, banned_until timestamptz)
language sql
stable
security definer
set search_path = public, auth
as $$
  select true, p.banned_until
  from public.profiles p
  where lower(p.email) = lower(trim(coalesce(p_email, '')))
    and coalesce(p.is_banned, false) = true
    and (p.banned_until is null or p.banned_until > now())
  limit 1;
$$;
revoke all on function public.get_ban_notice(text) from public;
grant execute on function public.get_ban_notice(text) to anon, authenticated;

-- Admin: en az p_min_count uyari almis kullanicilar
create or replace function public.admin_list_warned_users(p_min_count integer default 3)
returns table (user_id uuid, username text, avatar_url text, is_banned boolean, warning_count bigint, last_warning_at timestamptz)
language plpgsql
stable
security definer
set search_path = public, auth
as $$
begin
  if not public.is_current_user_admin() then
    raise exception 'admin_required';
  end if;
  return query
  select p.id, p.username, p.avatar_url, public.is_user_currently_banned(p.id), count(w.id), max(w.created_at)
  from public.warnings w
  join public.profiles p on p.id = w.user_id
  group by p.id, p.username, p.avatar_url
  having count(w.id) >= greatest(coalesce(p_min_count, 3), 1)
  order by max(w.created_at) desc
  limit 200;
end;
$$;
revoke all on function public.admin_list_warned_users(integer) from public;
grant execute on function public.admin_list_warned_users(integer) to authenticated;


revoke all on function public.is_profile_admin(uuid) from public;
grant execute on function public.is_profile_admin(uuid) to anon, authenticated, service_role;
revoke all on function public.is_user_currently_banned(uuid) from public;
grant execute on function public.is_user_currently_banned(uuid) to anon, authenticated, service_role;
revoke all on function public.has_blocked(uuid, uuid) from public;
grant execute on function public.has_blocked(uuid, uuid) to authenticated, service_role;

-- (Onceki taslakta olan cihaz kontrolu kaldirildi; varsa temizlenir)
drop function if exists public.admin_list_evasion_flags();
drop table if exists public.ban_evasion_flags;
drop table if exists public.banned_device_tokens;

commit;
