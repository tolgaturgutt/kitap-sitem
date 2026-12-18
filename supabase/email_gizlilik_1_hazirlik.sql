-- =====================================================================
-- EMAIL GİZLİLİĞİ — ADIM 1: HAZIRLIK (geriye uyumlu, ŞİMDİ çalıştırılabilir)
-- 2026-12-18
--
-- Bu dosya HİÇBİR izni kaldırmaz. Sadece ekler:
--   * email yerine kullanılacak user_id sütunları (+ eski kayıtları doldurur)
--   * eski istemciler email gönderse bile user_id'yi otomatik dolduran trigger
--   * profiles.email'in kullanıcı tarafından başkasının email'ine
--     çevrilmesini engelleyen koruma
--   * yeni uygulamanın ihtiyaç duyduğu RPC'ler
--   * book_list_stats ve liderlik RPC'sine "admin mi" bilgisi (email'siz)
--
-- Eski mobil sürümler ve mevcut site bu dosyadan sonra aynen çalışır.
-- Tamamı tek transaction: bir hata olursa hiçbir şey uygulanmaz.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1) user_id sütunları
-- ---------------------------------------------------------------------
alter table public.follows            add column if not exists user_id uuid;
alter table public.pano_votes         add column if not exists user_id uuid;
alter table public.chapter_votes      add column if not exists user_id uuid;
alter table public.book_votes         add column if not exists user_id uuid;
alter table public.event_participants add column if not exists user_id uuid;

-- Eski kayıtları profiles üzerinden doldur (panolar dahil: 3529 satırı boş)
update public.follows t            set user_id = p.id from public.profiles p where t.user_id is null and t.user_email is not null and lower(p.email) = lower(t.user_email);
update public.pano_votes t         set user_id = p.id from public.profiles p where t.user_id is null and t.user_email is not null and lower(p.email) = lower(t.user_email);
update public.chapter_votes t      set user_id = p.id from public.profiles p where t.user_id is null and t.user_email is not null and lower(p.email) = lower(t.user_email);
update public.book_votes t         set user_id = p.id from public.profiles p where t.user_id is null and t.user_email is not null and lower(p.email) = lower(t.user_email);
update public.event_participants t set user_id = p.id from public.profiles p where t.user_id is null and t.user_email is not null and lower(p.email) = lower(t.user_email);
update public.panolar t            set user_id = p.id from public.profiles p where t.user_id is null and t.user_email is not null and lower(p.email) = lower(t.user_email);

create index if not exists follows_user_id_idx            on public.follows (user_id);
create index if not exists pano_votes_user_id_idx         on public.pano_votes (user_id);
create index if not exists chapter_votes_user_id_idx      on public.chapter_votes (user_id);
create index if not exists book_votes_user_id_idx         on public.book_votes (user_id);
create index if not exists event_participants_user_id_idx on public.event_participants (user_id);
create index if not exists panolar_user_id_idx            on public.panolar (user_id);

-- ---------------------------------------------------------------------
-- 2) Yeni satırlarda user_id'yi otomatik doldur
--    Kendi adına ekliyorsa auth.uid(); değilse email'den bul.
--    (İstemcinin başkasının user_id'sini yazmasını da engeller.)
-- ---------------------------------------------------------------------
create or replace function public.fill_user_id_from_email()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if auth.uid() is not null
     and new.user_email is not null
     and lower(new.user_email) = lower(coalesce(auth.email(), '')) then
    new.user_id := auth.uid();
  elsif new.user_id is null and new.user_email is not null then
    select p.id into new.user_id
    from public.profiles p
    where lower(p.email) = lower(new.user_email)
    limit 1;
  end if;
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['follows','pano_votes','chapter_votes','book_votes','event_participants','panolar']
  loop
    execute format('drop trigger if exists fill_user_id_from_email_trg on public.%I', t);
    execute format('create trigger fill_user_id_from_email_trg before insert on public.%I
                    for each row execute function public.fill_user_id_from_email()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 3) profiles.email koruması
--    Bugün bir kullanıcı kendi profilindeki email'i başka birininkine
--    çevirebiliyor (admin kontrolü ve bildirimler email'le eşleştiği için
--    tehlikeli). Artık her zaman auth.users'taki gerçek email yazılır.
-- ---------------------------------------------------------------------
create or replace function public.enforce_profile_email()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare v_email text;
begin
  if auth.uid() is null then
    return new; -- service role / auth trigger / SQL editor
  end if;
  select u.email into v_email from auth.users u where u.id = new.id;
  if v_email is not null then
    new.email := v_email;
  elsif tg_op = 'UPDATE' then
    new.email := old.email;
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_profile_email_trg on public.profiles;
create trigger enforce_profile_email_trg
before insert or update on public.profiles
for each row execute function public.enforce_profile_email();

-- ---------------------------------------------------------------------
-- 4) Admin listesi (email'siz): kullanıcı id'leri
-- ---------------------------------------------------------------------
create or replace function public.get_admin_user_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select p.id
  from public.profiles p
  join public.announcement_admins a on lower(a.user_email) = lower(p.email);
$$;
revoke all on function public.get_admin_user_ids() from public;
grant execute on function public.get_admin_user_ids() to anon, authenticated;

grant execute on function public.is_profile_admin(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 5) Kullanıcı adıyla giriş
--    Email'i yalnızca şifre doğruysa döndürür. Aynı kullanıcı adına
--    15 dakikada 10 hatalı denemeden sonra kilitlenir.
-- ---------------------------------------------------------------------
create extension if not exists pgcrypto;

create table if not exists public.login_lookup_attempts (
  id bigint generated always as identity primary key,
  username text not null,
  created_at timestamptz not null default now()
);
alter table public.login_lookup_attempts enable row level security; -- policy yok: istemci erişemez
create index if not exists login_lookup_attempts_idx on public.login_lookup_attempts (username, created_at desc);

create or replace function public.resolve_login_email(p_username text, p_password text)
returns text
language plpgsql
volatile
security definer
set search_path = public, extensions, auth
as $$
declare
  v_name  text := lower(trim(coalesce(p_username, '')));
  v_email text;
  v_hash  text;
begin
  if v_name = '' or coalesce(p_password, '') = '' then
    return null;
  end if;

  if (select count(*) from public.login_lookup_attempts a
      where a.username = v_name and a.created_at > now() - interval '15 minutes') >= 10 then
    raise exception 'Çok fazla deneme. Lütfen biraz sonra tekrar dene.' using errcode = 'P0001';
  end if;

  select u.email, u.encrypted_password into v_email, v_hash
  from public.profiles p
  join auth.users u on u.id = p.id
  where lower(p.username) = v_name
  limit 1;

  if v_hash is null or v_hash = '' or crypt(trim(p_password), v_hash) <> v_hash then
    insert into public.login_lookup_attempts (username) values (v_name);
    delete from public.login_lookup_attempts where created_at < now() - interval '1 day';
    return null;
  end if;

  return v_email;
end;
$$;
revoke all on function public.resolve_login_email(text, text) from public;
grant execute on function public.resolve_login_email(text, text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 6) Bildirim RPC'leri (istemcinin başkalarının email'ini okumasına gerek kalmasın)
-- ---------------------------------------------------------------------
-- Yeni bölüm: kitabı takip edenlere bildirim (aynı bölüm için bir kez)
create or replace function public.notify_new_chapter(p_chapter_id bigint)
returns integer
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_book_id bigint;
  v_book_title text;
  v_book_username text;
  v_actor text;
  v_count integer := 0;
begin
  select c.book_id, b.title, b.username into v_book_id, v_book_title, v_book_username
  from public.chapters c join public.books b on b.id = c.book_id
  where c.id = p_chapter_id and c.is_draft = false;

  if v_book_id is null then return 0; end if;
  if not public.can_manage_book(v_book_id) then
    raise exception 'Bu bölüm için bildirim gönderme yetkin yok.' using errcode = '42501';
  end if;
  if exists (select 1 from public.notifications n where n.type = 'new_chapter' and n.chapter_id = p_chapter_id) then
    return 0;
  end if;

  select coalesce(p.username, v_book_username, 'Yazar') into v_actor
  from (select 1) s left join public.profiles p on p.id = auth.uid();

  insert into public.notifications (recipient_email, actor_username, type, book_title, book_id, chapter_id, is_read, created_at)
  select distinct f.user_email, v_actor, 'new_chapter', v_book_title, v_book_id, p_chapter_id, false, now()
  from public.follows f
  where f.book_id = v_book_id
    and f.user_email is not null
    and lower(f.user_email) <> lower(coalesce(auth.email(), ''));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.notify_new_chapter(bigint) from public;
grant execute on function public.notify_new_chapter(bigint) to authenticated;

-- Yazar takibi: takip edilen kişiye bildirim (gerçekten takip ediyorsa, saatte bir)
create or replace function public.notify_user_follow(p_target uuid)
returns boolean
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_recipient text;
  v_actor text;
begin
  if auth.uid() is null or p_target is null or p_target = auth.uid() then return false; end if;
  if not exists (select 1 from public.author_follows f where f.follower_id = auth.uid() and f.followed_id = p_target) then
    return false;
  end if;

  select email into v_recipient from public.profiles where id = p_target;
  select coalesce(username, 'Biri') into v_actor from public.profiles where id = auth.uid();
  if v_recipient is null then return false; end if;

  if exists (
    select 1 from public.notifications n
    where n.type = 'follow' and lower(n.recipient_email) = lower(v_recipient)
      and n.actor_username = v_actor and n.created_at > now() - interval '1 hour'
  ) then
    return false;
  end if;

  insert into public.notifications (recipient_email, actor_username, type, book_title, is_read, created_at)
  values (v_recipient, coalesce(v_actor, 'Biri'), 'follow', null, false, now());
  return true;
end;
$$;
revoke all on function public.notify_user_follow(uuid) from public;
grant execute on function public.notify_user_follow(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 7) book_list_stats: sona "admin mi" sütunları eklenir (email sütunları
--    şimdilik duruyor; ADIM 2'de NULL olacak)
-- ---------------------------------------------------------------------
create or replace view public.book_list_stats
with (security_invoker = true)
as
with chapter_stats as (
  select chapters.book_id, count(*)::bigint as published_chapter_count, coalesce(sum(chapters.views), 0)::bigint as total_views
  from public.chapters where chapters.is_draft = false group by chapters.book_id
),
recent_comments as (
  select comments.book_id, count(*)::bigint as recent_comment_count
  from public.comments where comments.created_at >= now() - interval '10 days' group by comments.book_id
),
recent_follows as (
  select follows.book_id, count(*)::bigint as recent_follow_count
  from public.follows where follows.created_at >= now() - interval '10 days' and follows.book_id is not null group by follows.book_id
),
recent_votes as (
  select chapters.book_id, count(*)::bigint as recent_vote_count
  from public.chapter_votes join public.chapters on chapters.id = chapter_votes.chapter_id
  where chapter_votes.created_at >= now() - interval '10 days' and chapters.is_draft = false group by chapters.book_id
)
select
  books.id, books.title, books.cover_url, books.category, books.is_completed, books.is_editors_choice,
  books.user_id,
  books.user_email,
  coalesce(owner_profile.username, books.username) as username,
  coalesce(owner_profile.email, books.user_email) as author_email,
  owner_profile.role as author_role,
  books.co_author_id, books.co_author_status,
  case when books.co_author_status = 'accepted' then co_author_profile.username else null end as co_author_name,
  case when books.co_author_status = 'accepted' then co_author_profile.email else null end as co_author_email,
  case when books.co_author_status = 'accepted' then co_author_profile.role else null end as co_author_role,
  coalesce(books.total_comment_count, 0)::bigint as total_comments,
  coalesce(books.total_votes, 0)::bigint as total_votes,
  chapter_stats.total_views,
  coalesce(recent_comments.recent_comment_count, 0)::bigint as recent_comment_count,
  coalesce(recent_follows.recent_follow_count, 0)::bigint as recent_follow_count,
  coalesce(recent_votes.recent_vote_count, 0)::bigint as recent_vote_count,
  (coalesce(recent_follows.recent_follow_count, 0) * 20 + coalesce(recent_comments.recent_comment_count, 0) * 3 + coalesce(recent_votes.recent_vote_count, 0) * 5)::bigint as interaction_score,
  public.is_profile_admin(books.user_id) as author_is_admin,
  (books.co_author_status = 'accepted' and public.is_profile_admin(books.co_author_id)) as co_author_is_admin
from public.books
join chapter_stats on chapter_stats.book_id = books.id
left join public.profiles as owner_profile on owner_profile.id = books.user_id
left join public.profiles as co_author_profile on co_author_profile.id = books.co_author_id
left join recent_comments on recent_comments.book_id = books.id
left join recent_follows on recent_follows.book_id = books.id
left join recent_votes on recent_votes.book_id = books.id
where books.is_draft = false and chapter_stats.published_chapter_count > 0;

-- Görünüm tipi değişti; fonksiyonu aynı haliyle yeniden oluştur
create or replace function public.get_home_category_books(p_categories text[], p_per_category integer default 10)
returns setof public.book_list_stats
language sql stable security invoker set search_path = ''
as $$
  select selected.*
  from unnest(coalesce(p_categories, array[]::text[])) as requested(category_name)
  cross join lateral (
    select stats.* from public.book_list_stats as stats
    where stats.category = requested.category_name
    order by md5(stats.id::text || current_date::text)
    limit least(greatest(coalesce(p_per_category, 10), 1), 20)
  ) as selected;
$$;
revoke all on function public.get_home_category_books(text[], integer) from public;
grant execute on function public.get_home_category_books(text[], integer) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 8) Liderlik RPC'si: author_is_admin eklenir (author_email şimdilik duruyor)
-- ---------------------------------------------------------------------
create or replace function public.get_leaderboard_book_rankings(
  p_week_start timestamptz, p_month_start timestamptz, p_last_week_start timestamptz, p_limit integer default 10
)
returns jsonb
language sql stable security invoker set search_path = ''
as $$
  with period_counts as (
    select chapters.book_id,
      count(*) filter (where chapter_views.created_at >= p_week_start)::bigint as weekly_reads,
      count(*) filter (where chapter_views.created_at >= p_month_start)::bigint as monthly_reads,
      count(*) filter (where chapter_views.created_at >= p_last_week_start and chapter_views.created_at < p_week_start)::bigint as last_week_reads
    from public.chapter_views
    join public.chapters on chapters.id = chapter_views.chapter_id
    join public.books on books.id = chapters.book_id
    where chapter_views.created_at >= least(p_month_start, p_last_week_start)
      and chapters.is_draft = false and books.is_draft = false
    group by chapters.book_id
  ),
  period_books as (
    select books.id, books.title, books.cover_url, books.user_id,
      coalesce(profiles.username, books.username) as author_username,
      coalesce(profiles.email, books.user_email) as author_email,
      profiles.role as author_role,
      public.is_profile_admin(books.user_id) as author_is_admin,
      period_counts.weekly_reads, period_counts.monthly_reads, period_counts.last_week_reads
    from period_counts
    join public.books on books.id = period_counts.book_id
    left join public.profiles on profiles.id = books.user_id
  )
  select jsonb_build_object(
    'weekly', coalesce((select jsonb_agg(to_jsonb(r)) from (select * from period_books where weekly_reads > 0 order by weekly_reads desc, id limit least(greatest(coalesce(p_limit, 10), 1), 25)) r), '[]'::jsonb),
    'monthly', coalesce((select jsonb_agg(to_jsonb(r)) from (select * from period_books where monthly_reads > 0 order by monthly_reads desc, id limit least(greatest(coalesce(p_limit, 10), 1), 25)) r), '[]'::jsonb),
    'last_week', coalesce((select jsonb_agg(to_jsonb(r)) from (select * from period_books where last_week_reads > 0 order by last_week_reads desc, id limit least(greatest(coalesce(p_limit, 10), 1), 25)) r), '[]'::jsonb),
    'all_time', coalesce((select jsonb_agg(to_jsonb(r)) from (
        select s.id, s.title, s.cover_url, s.user_id, s.username as author_username, s.author_email, s.author_role, s.author_is_admin, s.total_views
        from public.book_list_stats s order by s.total_views desc, s.id limit least(greatest(coalesce(p_limit, 10), 1), 25)) r), '[]'::jsonb)
  );
$$;
revoke all on function public.get_leaderboard_book_rankings(timestamptz, timestamptz, timestamptz, integer) from public;
grant execute on function public.get_leaderboard_book_rankings(timestamptz, timestamptz, timestamptz, integer) to anon, authenticated;

commit;

notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------
-- KONTROL (çalıştırdıktan sonra): hepsi 0 olmalı ya da çok küçük olmalı.
-- user_id'si boş kalanlar, profili silinmiş eski hesaplara aittir.
-- ---------------------------------------------------------------------
-- select 'follows' t, count(*) from public.follows where user_id is null
-- union all select 'pano_votes', count(*) from public.pano_votes where user_id is null
-- union all select 'chapter_votes', count(*) from public.chapter_votes where user_id is null
-- union all select 'book_votes', count(*) from public.book_votes where user_id is null
-- union all select 'event_participants', count(*) from public.event_participants where user_id is null
-- union all select 'panolar', count(*) from public.panolar where user_id is null;
