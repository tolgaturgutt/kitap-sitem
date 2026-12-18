-- Güvenlik sıkılaştırma 1 (2026-12-17): başkası adına uyarı, bildirim ve pano eklenmesini engeller.
begin;

-- Uyarılar: yalnızca adminler ekleyebilir
drop policy if exists "Admins can insert warnings" on public.warnings;
drop policy if exists "Sadece adminler uyari ekler" on public.warnings;
create policy "Sadece adminler uyari ekler" on public.warnings
  for insert to authenticated
  with check (public.is_current_user_admin());

-- Bildirimler: herkese açık ekleme kuralları kaldırılıyor.
-- Sunucu (API) ve veritabanı fonksiyonları zaten yetkili hesapla yazıyor, etkilenmez.
drop policy if exists "Notification Insert" on public.notifications;
drop policy if exists "Bildirim yazma" on public.notifications;
drop policy if exists "Dışarıdan bildirim eklenebilir" on public.notifications;
drop policy if exists "Herkes bildirim oluşturabilir" on public.notifications;
drop policy if exists "Guvenli bildirim ekleme" on public.notifications;
create policy "Guvenli bildirim ekleme" on public.notifications
  for insert to authenticated
  with check (
    public.is_current_user_admin()
    or (
      type = 'follow'
      and actor_username = (select p.username from public.profiles p where p.id = auth.uid())
      and exists (
        select 1 from public.author_follows af
        join public.profiles t on t.id = af.followed_id
        where af.follower_id = auth.uid() and lower(t.email) = lower(recipient_email)
      )
    )
    or (type = 'new_chapter' and book_id is not null and public.can_manage_book(book_id::bigint))
  );

-- Ortak yazara bildirim kopyalayan tetikleyici kendi yetkisiyle çalışsın (yeni kurala takılmasın)
alter function public.duplicate_notif_for_coauthor() security definer set search_path = public;

-- Panolar: herkes kendi adına (adminler serbest)
drop policy if exists "Herkes pano oluşturabilir" on public.panolar;
drop policy if exists "Kullanici kendi adina pano olusturur" on public.panolar;
create policy "Kullanici kendi adina pano olusturur" on public.panolar
  for insert to authenticated
  with check (public.is_current_user_admin() or lower(user_email) = lower(auth.jwt() ->> 'email'));

commit;
