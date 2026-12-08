-- ===== 20261208120000_labcoin_reward_2_premium_400.sql =====
-- Odullu reklam basina 2 LabCoin ve Premium (mavi tik) fiyatini 400 LabCoin'e dusurme.

do $do$
declare
  c record;
begin
  for c in
    select con.conname
    from pg_constraint con
    where con.conrelid = 'public.labcoin_reward_claims'::regclass
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%amount%'
  loop
    execute format('alter table public.labcoin_reward_claims drop constraint %I', c.conname);
  end loop;
end;
$do$;

alter table public.labcoin_reward_claims
  alter column amount set default 2,
  add constraint labcoin_reward_claims_amount_check check (amount in (1, 2));

create or replace function public.get_labcoin_status()
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  actor_id uuid := auth.uid();
  actor_email text := coalesce(auth.jwt() ->> 'email', '');
  current_balance integer;
  claims_today integer;
  last_claim_at timestamptz;
  next_claim_at timestamptz;
  day_start timestamptz;
  profile_is_premium boolean;
  profile_premium_expires_at timestamptz;
  profile_premium_is_permanent boolean;
  actor_is_admin boolean;
begin
  if actor_id is null then
    raise exception 'Authentication is required.';
  end if;

  perform public.expire_premium_memberships();

  insert into public.labcoin_wallets (user_id)
  values (actor_id)
  on conflict (user_id) do nothing;

  select wallet.balance
  into current_balance
  from public.labcoin_wallets wallet
  where wallet.user_id = actor_id;

  select
    coalesce(
      profile.role = 'premium'
      and (
        profile.premium_expires_at is null
        or profile.premium_expires_at > now()
      ),
      false
    ),
    profile.premium_expires_at,
    coalesce(
      profile.role = 'premium'
      and profile.premium_expires_at is null,
      false
    )
  into
    profile_is_premium,
    profile_premium_expires_at,
    profile_premium_is_permanent
  from public.profiles profile
  where profile.id = actor_id;

  actor_is_admin := exists (
    select 1
    from public.announcement_admins admin
    where lower(admin.user_email) = lower(actor_email)
  );

  day_start :=
    date_trunc('day', timezone('Europe/Istanbul', now()))
    at time zone 'Europe/Istanbul';

  select count(*)::integer, max(claim.claimed_at)
  into claims_today, last_claim_at
  from public.labcoin_reward_claims claim
  where claim.user_id = actor_id
    and claim.claimed_at >= day_start
    and claim.claimed_at < day_start + interval '1 day';

  next_claim_at :=
    case
      when last_claim_at is null then null
      else last_claim_at + interval '30 minutes'
    end;

  return jsonb_build_object(
    'balance', coalesce(current_balance, 0),
    'claims_today', coalesce(claims_today, 0),
    'daily_limit', 4,
    'next_claim_at', next_claim_at,
    'can_claim',
      coalesce(claims_today, 0) < 4
      and (next_claim_at is null or now() >= next_claim_at),
    'is_premium', coalesce(profile_is_premium, false),
    'premium_expires_at', profile_premium_expires_at,
    'premium_is_permanent', coalesce(profile_premium_is_permanent, false),
    'is_admin', actor_is_admin,
    'has_premium_access',
      coalesce(profile_is_premium, false) or actor_is_admin,
    'premium_price', 400,
    'premium_duration_months', 1,
    'can_purchase_premium',
      not (coalesce(profile_is_premium, false) or actor_is_admin)
      and coalesce(current_balance, 0) >= 400,
    'server_now', now()
  );
end;
$$;

create or replace function public.claim_labcoin_reward(p_reward_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  actor_id uuid := auth.uid();
  claims_today integer;
  last_claim_at timestamptz;
  next_claim_at timestamptz;
  day_start timestamptz;
  new_balance integer;
  status_payload jsonb;
begin
  if actor_id is null then
    raise exception 'Authentication is required.';
  end if;

  if p_reward_token is null then
    raise exception 'LABCOIN_REWARD_TOKEN_REQUIRED';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(actor_id::text, 0));

  if exists (
    select 1
    from public.labcoin_reward_claims claim
    where claim.user_id = actor_id
      and claim.reward_token = p_reward_token
  ) then
    status_payload := public.get_labcoin_status();
    return status_payload || jsonb_build_object('earned', false, 'duplicate', true);
  end if;

  day_start :=
    date_trunc('day', timezone('Europe/Istanbul', now()))
    at time zone 'Europe/Istanbul';

  select count(*)::integer, max(claim.claimed_at)
  into claims_today, last_claim_at
  from public.labcoin_reward_claims claim
  where claim.user_id = actor_id
    and claim.claimed_at >= day_start
    and claim.claimed_at < day_start + interval '1 day';

  if coalesce(claims_today, 0) >= 4 then
    raise exception using
      message = 'LABCOIN_DAILY_LIMIT_REACHED',
      detail = 'Bir kullanici Istanbul gunune gore en fazla 4 odullu reklam kazanabilir.';
  end if;

  next_claim_at :=
    case
      when last_claim_at is null then null
      else last_claim_at + interval '30 minutes'
    end;

  if next_claim_at is not null and now() < next_claim_at then
    raise exception using
      message = 'LABCOIN_COOLDOWN_ACTIVE',
      detail = next_claim_at::text;
  end if;

  insert into public.labcoin_reward_claims (user_id, reward_token, amount)
  values (actor_id, p_reward_token, 2);

  insert into public.labcoin_wallets (user_id, balance)
  values (actor_id, 2)
  on conflict (user_id) do update
    set balance = public.labcoin_wallets.balance + 2,
        updated_at = now()
  returning balance into new_balance;

  status_payload := public.get_labcoin_status();
  return status_payload || jsonb_build_object(
    'earned', true,
    'duplicate', false,
    'balance', new_balance
  );
end;
$$;

create or replace function public.purchase_premium_with_labcoin()
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  actor_id uuid := auth.uid();
  actor_email text := coalesce(auth.jwt() ->> 'email', '');
  profile_role text;
  profile_premium_expires_at timestamptz;
  profile_is_active_premium boolean;
  actor_is_admin boolean;
  new_balance integer;
  new_premium_expires_at timestamptz;
  purchase_reference text;
  status_payload jsonb;
begin
  if actor_id is null then
    raise exception 'Authentication is required.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(actor_id::text, 0));
  perform public.expire_premium_memberships();

  select profile.role, profile.premium_expires_at
  into profile_role, profile_premium_expires_at
  from public.profiles profile
  where profile.id = actor_id
  for update;

  if not found then
    raise exception 'PROFILE_NOT_FOUND';
  end if;

  actor_is_admin := exists (
    select 1
    from public.announcement_admins admin
    where lower(admin.user_email) = lower(actor_email)
  );

  profile_is_active_premium :=
    profile_role = 'premium'
    and (
      profile_premium_expires_at is null
      or profile_premium_expires_at > now()
    );

  if profile_is_active_premium or actor_is_admin then
    status_payload := public.get_labcoin_status();
    return status_payload || jsonb_build_object(
      'purchased', false,
      'already_premium', true
    );
  end if;

  insert into public.labcoin_wallets (user_id)
  values (actor_id)
  on conflict (user_id) do nothing;

  update public.labcoin_wallets wallet
  set
    balance = wallet.balance - 400,
    updated_at = now()
  where wallet.user_id = actor_id
    and wallet.balance >= 400
  returning wallet.balance into new_balance;

  if not found then
    raise exception using
      message = 'LABCOIN_INSUFFICIENT_BALANCE',
      detail = 'Premium uyelik icin 400 LabCoin gerekir.';
  end if;

  new_premium_expires_at := now() + interval '1 month';
  purchase_reference := format(
    'monthly-premium:%s:%s',
    txid_current(),
    clock_timestamp()
  );

  perform set_config('kitaplab.premium_purchase', 'allowed', true);

  update public.profiles
  set
    role = 'premium',
    premium_expires_at = new_premium_expires_at,
    updated_at = now()
  where id = actor_id;

  perform set_config('kitaplab.premium_purchase', 'off', true);

  if not exists (
    select 1
    from public.profiles profile
    where profile.id = actor_id
      and profile.role = 'premium'
      and profile.premium_expires_at = new_premium_expires_at
  ) then
    raise exception 'PREMIUM_ROLE_UPDATE_FAILED';
  end if;

  insert into public.labcoin_transactions (
    user_id,
    amount,
    transaction_type,
    reference_key,
    description
  )
  values (
    actor_id,
    -400,
    'premium_purchase',
    purchase_reference,
    '1 aylik KitapLab Premium uyeligi'
  );

  status_payload := public.get_labcoin_status();
  return status_payload || jsonb_build_object(
    'purchased', true,
    'already_premium', false,
    'balance', new_balance
  );
end;
$$;

notify pgrst, 'reload schema';

-- ===== 20261208120100_lock_pano_polls_allow_pano_edit.sql =====
-- Pano duzenleme: anketler olusturulduktan sonra kilitli kalir,
-- ama panonun basligi, icerigi, kitabi, bolumu ve gorseli duzenlenebilir.
--
-- Onceki surum normal (anketsiz) panolarda da poll_question/poll_allows_multiple
-- kolonlarina yaziyor ve pano_poll_options tablosundan silme yapiyordu.
-- Anket degisikligini engelleyen kural bu islemleri de reddettigi icin normal
-- panolar da duzenlenemez hale gelmisti. Bu surum anket kolonlarina ve anket
-- tablolarina hic dokunmaz; anket parametreleri geriye uyumluluk icin kabul
-- edilir ama yok sayilir.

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

-- ===== 20261208120200_add_picture_books.sql =====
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

