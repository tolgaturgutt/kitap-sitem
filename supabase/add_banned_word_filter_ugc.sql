-- Apple 1.2 (UGC): yasakli kelime filtresi veritabaninda zorunlu.
-- Yorum, pano yorumu, alinti yorumu ve panolarda banned_words listesindeki
-- (aktif) bir kelime tam kelime olarak geciyorsa kayit reddedilir.
-- Site ve uygulama ikisi de bu kurala tabidir. Adminler muaf.

create or replace function public.find_banned_word(p_text text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select bw.word
  from public.banned_words bw
  where coalesce(bw.is_active, true)
    and length(trim(bw.word)) > 0
    and lower(trim(bw.word)) = any (
      regexp_split_to_array(lower(coalesce(p_text, '')), '[^[:alnum:]]+')
    )
  limit 1;
$$;

revoke all on function public.find_banned_word(text) from public;
grant execute on function public.find_banned_word(text) to authenticated, anon;

create or replace function public.guard_banned_words()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  new_json jsonb := to_jsonb(new);
  old_json jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end;
  combined text;
  hit text;
begin
  if public.is_current_user_admin() then
    return new;
  end if;

  -- Guncellemede metin degismediyse kontrol etme (begeni sayaci vb. guncellemeler)
  if tg_op = 'UPDATE'
     and (new_json->>'content') is not distinct from (old_json->>'content')
     and (new_json->>'title') is not distinct from (old_json->>'title') then
    return new;
  end if;

  combined := coalesce(new_json->>'title', '') || ' ' || coalesce(new_json->>'content', '');
  hit := public.find_banned_word(combined);
  if hit is not null then
    raise exception 'banned_content: uygunsuz kelime iceriyor'
      using errcode = 'P0001', hint = 'banned_content';
  end if;
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['comments', 'pano_comments', 'quote_comments', 'panolar'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists trg_guard_banned_words on public.%I', t);
      execute format(
        'create trigger trg_guard_banned_words before insert or update on public.%I
         for each row execute function public.guard_banned_words()', t);
    end if;
  end loop;
end $$;
