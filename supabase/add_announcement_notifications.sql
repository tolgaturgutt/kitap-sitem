-- KitapLab: duyuru bildirimleri
-- Bu dosyayı Supabase SQL Editor içinde bir kez çalıştırın.
-- Bildirimin hangi duyuruya ait olduğunu tutar; böylece:
--   * aynı duyuru için iki kez bildirim gönderilmez,
--   * bildirime tıklayınca doğru duyuru açılır.
-- (Bu dosya çalıştırılmasa da bildirimler gider; sadece bu iki özellik eksik kalır.)

alter table public.notifications
  add column if not exists announcement_id text;

create index if not exists notifications_announcement_id_idx
  on public.notifications (announcement_id)
  where announcement_id is not null;

comment on column public.notifications.announcement_id is
  'type = announcement olan bildirimlerde ilgili duyurunun kimliği.';
