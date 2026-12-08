-- Resimli kitaplar: tum uyeler olusturabilir.
-- Resimli kitaplar normal kitap tablosunda book_type = 'image' ile tutulur.
-- Bolum icerigi yalnizca sirali bolum gorsellerinden olusur:
--   <p><img src="..."></p><p><img src="..."></p>...
-- Her gorsel ayri bir paragraf oldugu icin paragraf yorum sistemi
-- (paragraph_keys) her gorsele ayri yorum yapilmasini saglar.

alter table public.books
  drop constraint if exists books_book_type_check;

alter table public.books
  add constraint books_book_type_check
  check (book_type in ('text', 'audio', 'image'));

alter table public.chapters
  add column if not exists image_count integer not null default 0;

alter table public.chapters
  drop constraint if exists chapters_image_count_nonnegative;

alter table public.chapters
  add constraint chapters_image_count_nonnegative
  check (image_count >= 0);

-- Sesli kitaplar Premium olarak kalir; resimli kitaplar herkese acik.
-- Ayrica bolumu olan bir kitabin turu degistirilemez.
create or replace function public.enforce_premium_audiobook()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') = 'service_role' then
    return new;
  end if;

  if (
    (tg_op = 'INSERT' and new.book_type = 'audio')
    or (
      tg_op = 'UPDATE'
      and (
        old.book_type = 'audio'
        or new.book_type = 'audio'
      )
    )
  ) and not public.can_use_premium_features() then
    raise exception using
      message = 'PREMIUM_AUDIOBOOK_REQUIRED',
      detail = 'Sesli kitaplari yalnizca premium kullanicilar ve adminler olusturabilir ve duzenleyebilir.';
  end if;

  if tg_op = 'UPDATE'
    and old.book_type is distinct from new.book_type
    and exists (select 1 from public.chapters chapter where chapter.book_id = new.id)
  then
    raise exception using
      message = 'BOOK_TYPE_LOCKED',
      detail = 'Bolumu olan bir kitabin turu degistirilemez.';
  end if;

  return new;
end;
$$;

create or replace function public.enforce_picture_book_chapter()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  parent_book_type text;
  image_total integer := 0;
  invalid_image_total integer := 0;
  leftover_text text;
begin
  select book.book_type
  into parent_book_type
  from public.books book
  where book.id = new.book_id;

  select count(*)::integer
  into image_total
  from regexp_matches(
    coalesce(new.content, ''),
    '<img[^>]+src="([^"]+)"[^>]*>',
    'gi'
  ) matches;

  new.image_count := coalesce(image_total, 0);

  if parent_book_type is distinct from 'image' then
    return new;
  end if;

  if image_total = 0 then
    raise exception using
      message = 'PICTURE_BOOK_IMAGE_REQUIRED',
      detail = 'Resimli kitap bolumunde en az bir gorsel bulunmalidir.';
  end if;

  if image_total > 100 then
    raise exception using
      message = 'PICTURE_BOOK_TOO_MANY_IMAGES',
      detail = 'Bir resimli kitap bolumunde en fazla 100 gorsel olabilir.';
  end if;

  select count(*)::integer
  into invalid_image_total
  from regexp_matches(
    coalesce(new.content, ''),
    '<img[^>]+src="([^"]+)"[^>]*>',
    'gi'
  ) matches
  where position('/storage/v1/object/public/images/chapter-images/' in matches[1]) = 0;

  if invalid_image_total > 0 then
    raise exception using
      message = 'INVALID_PICTURE_BOOK_IMAGE_URL',
      detail = 'Resimli kitap gorselleri KitapLab deposunda bulunmalidir.';
  end if;

  leftover_text := regexp_replace(coalesce(new.content, ''), '<img[^>]*>', '', 'gi');
  leftover_text := regexp_replace(leftover_text, '</?p[^>]*>|<br\s*/?>', '', 'gi');
  leftover_text := regexp_replace(leftover_text, '&nbsp;|\s', '', 'g');

  if leftover_text <> '' then
    raise exception using
      message = 'PICTURE_BOOK_IMAGES_ONLY',
      detail = 'Resimli kitap bolumleri yalnizca gorsellerden olusabilir.';
  end if;

  if nullif(trim(coalesce(new.audio_url, '')), '') is not null then
    raise exception using
      message = 'PICTURE_BOOK_IMAGES_ONLY',
      detail = 'Resimli kitap bolumlerine ses dosyasi eklenemez.';
  end if;

  new.word_count := 0;

  return new;
end;
$$;

drop trigger if exists enforce_picture_book_chapter on public.chapters;
create trigger enforce_picture_book_chapter
before insert or update of
  title,
  content,
  audio_url,
  is_draft
on public.chapters
for each row
execute function public.enforce_picture_book_chapter();

-- Resimli kitap gorselleri: her uye kendi klasorune yukleyebilir.
-- Yol: images/chapter-images/<uid>/picture-books/<kitap_id>/<dosya>
drop policy if exists "picture_book_image_uploads" on storage.objects;
create policy "picture_book_image_uploads"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'images'
  and owner_id = auth.uid()::text
  and name like 'chapter-images/' || auth.uid()::text || '/picture-books/%'
);

-- Bolum gorseli kurallari (Plus/Premium) normal kitaplar icin gecerli kalir,
-- resimli kitap bolumlerinde gorsel kontrolu atlanir.
create or replace function public.is_picture_book(p_book_id bigint)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.books book
    where book.id = p_book_id and book.book_type = 'image'
  );
$$;

create or replace function public.enforce_chapter_image_permissions()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  old_image_sources text[] := array[]::text[];
  new_image_sources text[] := array[]::text[];
  old_image_count integer := 0;
  new_image_count integer := 0;
begin
  if coalesce(auth.jwt() ->> 'role', '') = 'service_role' then
    return new;
  end if;

  if public.is_picture_book(new.book_id) then
    return new;
  end if;

  select
    coalesce(array_agg(matches[1]), array[]::text[]),
    count(*)::integer
  into new_image_sources, new_image_count
  from regexp_matches(coalesce(new.content, ''), '<img[^>]+src="([^"]+)"[^>]*>', 'gi') as matches;

  if tg_op = 'UPDATE' then
    select
      coalesce(array_agg(matches[1]), array[]::text[]),
      count(*)::integer
    into old_image_sources, old_image_count
    from regexp_matches(coalesce(old.content, ''), '<img[^>]+src="([^"]+)"[^>]*>', 'gi') as matches;
  end if;

  if (
    new_image_count <> old_image_count
    or new_image_sources is distinct from old_image_sources
    or (coalesce(new.content, '') ~* '<img' and new_image_count = 0)
  ) and not public.can_use_chapter_images() then
    raise exception using
      message = 'CHAPTER_IMAGES_REQUIRE_PREMIUM',
      detail = 'Bolum gorsellerini yalnizca premium kullanicilar ve adminler degistirebilir.';
  end if;

  return new;
end;
$$;

create or replace function public.enforce_chapter_media_permissions()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  old_image_sources text[] := array[]::text[];
  new_image_sources text[] := array[]::text[];
  old_audio_sources text[] := array[]::text[];
  new_audio_sources text[] := array[]::text[];
  picture_book boolean;
begin
  if coalesce(auth.jwt() ->> 'role', '') = 'service_role' then
    return new;
  end if;

  picture_book := public.is_picture_book(new.book_id);

  select coalesce(array_agg(matches[1]), array[]::text[])
  into new_image_sources
  from regexp_matches(coalesce(new.content, ''), '<img[^>]+src="([^"]+)"[^>]*>', 'gi') matches;

  select coalesce(array_agg(matches[1]), array[]::text[])
  into new_audio_sources
  from regexp_matches(coalesce(new.content, ''), '<audio[^>]+src="([^"]+)"[^>]*>', 'gi') matches;

  if tg_op = 'UPDATE' then
    select coalesce(array_agg(matches[1]), array[]::text[])
    into old_image_sources
    from regexp_matches(coalesce(old.content, ''), '<img[^>]+src="([^"]+)"[^>]*>', 'gi') matches;

    select coalesce(array_agg(matches[1]), array[]::text[])
    into old_audio_sources
    from regexp_matches(coalesce(old.content, ''), '<audio[^>]+src="([^"]+)"[^>]*>', 'gi') matches;
  end if;

  if not picture_book
    and (
      new_image_sources is distinct from old_image_sources
      or (coalesce(new.content, '') ~* '<img' and cardinality(new_image_sources) = 0)
    )
    and not public.can_use_plus_features()
  then
    raise exception using
      message = 'CHAPTER_IMAGES_REQUIRE_PLUS',
      detail = 'Bolum gorsellerini yalnizca Plus, Premium kullanicilar ve adminler degistirebilir.';
  end if;

  if (
    new_audio_sources is distinct from old_audio_sources
    or (coalesce(new.content, '') ~* '<audio' and cardinality(new_audio_sources) = 0)
  )
    and not public.can_use_premium_features()
  then
    raise exception using
      message = 'CHAPTER_AUDIO_REQUIRE_PREMIUM',
      detail = 'Bolum seslerini yalnizca Premium kullanicilar ve adminler degistirebilir.';
  end if;

  return new;
end;
$$;

-- Mevcut bolumlerin gorsel sayisini doldur.
update public.chapters chapter
set image_count = counted.total
from (
  select
    inner_chapter.id,
    (
      select count(*)::integer
      from regexp_matches(
        coalesce(inner_chapter.content, ''),
        '<img[^>]+src="([^"]+)"[^>]*>',
        'gi'
      ) matches
    ) as total
  from public.chapters inner_chapter
  where coalesce(inner_chapter.content, '') ~* '<img'
) counted
where chapter.id = counted.id
  and chapter.image_count is distinct from counted.total;

notify pgrst, 'reload schema';
