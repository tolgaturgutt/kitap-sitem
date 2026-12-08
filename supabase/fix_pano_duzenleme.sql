-- PANO DUZENLEME DUZELTMESI (2026-12-08)
-- Supabase SQL Editor'de tamamini calistir.
--
-- Sorun: canli veritabanindaki eski update_pano_with_poll fonksiyonu anket
-- alanlarina da yaziyor. Site artik anket alanlarini bos gonderdigi icin
-- anketli panolarda PANO_POLL_QUESTION_INVALID hatasi aliniyor, anketsiz
-- panolarda da anket kolonlarina yazma yuzunden guncelleme reddediliyor.
-- Bu dosya fonksiyonu anketlere hic dokunmayan surumle degistirir.
-- Anketler kilitli kalir; baslik, icerik, kitap, bolum ve gorsel duzenlenir.

-- Fonksiyon updated_at kolonuna yazar; kolon yoksa olustur (varsa bir sey yapmaz).
alter table public.panolar
  add column if not exists updated_at timestamptz;

create or replace function public.update_pano_with_poll(
  p_pano_id uuid,
  p_title text,
  p_content text,
  p_book_id bigint,
  p_chapter_id bigint,
  p_image_url text,
  p_has_poll boolean,
  p_question text,
  p_allows_multiple boolean,
  p_options text[]
)
returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  actor_id uuid := auth.uid();
  actor_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  target_pano public.panolar%rowtype;
begin
  if actor_id is null or actor_email = '' then
    raise exception using message = 'AUTHENTICATION_REQUIRED';
  end if;

  select *
  into target_pano
  from public.panolar
  where id = p_pano_id
  for update;

  if not found then
    raise exception using message = 'PANO_NOT_FOUND';
  end if;

  if not (
    target_pano.user_id = actor_id
    or lower(coalesce(target_pano.user_email, '')) = actor_email
    or exists (
      select 1
      from public.announcement_admins admin_row
      where lower(admin_row.user_email) = actor_email
    )
  ) then
    raise exception using message = 'PANO_UPDATE_FORBIDDEN';
  end if;

  if nullif(btrim(coalesce(p_title, '')), '') is null then
    raise exception using message = 'PANO_TITLE_REQUIRED';
  end if;

  if nullif(btrim(coalesce(p_content, '')), '') is null then
    raise exception using message = 'PANO_CONTENT_REQUIRED';
  end if;

  -- Anket kolonlari (poll_question, poll_allows_multiple) ve
  -- pano_poll_options / pano_poll_votes bilerek guncellenmez.
  update public.panolar
  set
    title = btrim(p_title),
    content = btrim(p_content),
    book_id = p_book_id,
    chapter_id = case when p_book_id is null then null else p_chapter_id end,
    image_url = nullif(btrim(coalesce(p_image_url, '')), ''),
    updated_at = now()
  where id = p_pano_id;

  return p_pano_id;
end;
$$;

revoke all on function public.update_pano_with_poll(
  uuid, text, text, bigint, bigint, text, boolean, text, boolean, text[]
) from public, anon;

grant execute on function public.update_pano_with_poll(
  uuid, text, text, bigint, bigint, text, boolean, text, boolean, text[]
) to authenticated;

notify pgrst, 'reload schema';
