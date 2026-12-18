-- Güvenlik sıkılaştırma 2 (2026-12-17): yorum, oy ve takipler yalnızca kişinin kendi adına eklenebilir.
begin;

-- Yazar takibi: zaten "kendi adına" kuralı var; herkese açık olanı kaldır
drop policy if exists "Giris yapanlar yazar takip edebilir" on public.author_follows;

-- Kitap oyları
drop policy if exists "Giris yapanlar kitaba oy verebilir" on public.book_votes;
drop policy if exists "Kendi adina kitap oyu" on public.book_votes;
create policy "Kendi adina kitap oyu" on public.book_votes for insert to authenticated
  with check (lower(user_email) = lower(auth.email()));

-- Bölüm/kitap yorumları
drop policy if exists "Üyeler yorum yapabilir" on public.comments;
drop policy if exists "User Insert Comments" on public.comments;
drop policy if exists "Kendi adina yorum" on public.comments;
create policy "Kendi adina yorum" on public.comments for insert to authenticated
  with check (user_id = auth.uid() and (user_email is null or lower(user_email) = lower(auth.email())));

-- Kütüphane (kitap takibi)
drop policy if exists "Giriş yapanlar takip edebilir" on public.follows;
drop policy if exists "Kendi adina kutuphane" on public.follows;
create policy "Kendi adina kutuphane" on public.follows for insert to authenticated
  with check (lower(user_email) = lower(auth.email()));

-- Pano yorumları
drop policy if exists "Uye Yorum Atabilir" on public.pano_comments;
drop policy if exists "Kendi adina pano yorumu" on public.pano_comments;
create policy "Kendi adina pano yorumu" on public.pano_comments for insert to authenticated
  with check ((user_id is null or user_id = auth.uid()) and lower(user_email) = lower(auth.email()));

-- Pano beğenileri: zaten "kendi adına" kuralı var; herkese açık olanı kaldır
drop policy if exists "Uye Oy Verebilir" on public.pano_votes;

-- Kitap beğenileri (votes)
drop policy if exists "Giriş yapanlar oy verebilir" on public.votes;
drop policy if exists "Kendi adina oy" on public.votes;
create policy "Kendi adina oy" on public.votes for insert to authenticated
  with check (lower(user_email) = lower(auth.email()));

commit;
