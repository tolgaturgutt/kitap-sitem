-- Pano duzenleme duzeltmesi (2026-12-08)
-- update_pano_with_poll fonksiyonu panolar.updated_at kolonuna yazar.
-- Bu kolon hicbir migrationda eklenmedigi icin, yoksa her pano duzenlemesi
-- "column updated_at does not exist" hatasiyla basarisiz olur.
-- Kolon zaten varsa bu dosya hicbir sey degistirmez.

alter table public.panolar
  add column if not exists updated_at timestamptz;

notify pgrst, 'reload schema';
