-- KitapLab: pano serisi, seri odulleri, admin pano suresi, alinti/pano rozet sayaclari.
-- Tekrar calistirilabilir. Supabase SQL editorunde tek seferde calistir.

begin;

-- =====================================================================
-- 1) ADMIN PANO SURESI
-- Normal panolar akista 24 saat (profilde 1 hafta) gorunur; expires_at bos kalir.
-- Admin panolarinda expires_at = bitis zamani, 'infinity' = suresiz.
-- =====================================================================

alter table public.panolar add column if not exists expires_at timestamptz;

create index if not exists panolar_expires_at_idx
  on public.panolar (expires_at)
  where expires_at is not null;

create or replace function public.guard_pano_expiry()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  -- SQL editoru / service role serbest
  if auth.uid() is null or coalesce(auth.jwt() ->> 'role', '') = 'service_role' then
    return new;
  end if;

  if public.is_current_user_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.expires_at := null;
  else
    new.expires_at := old.expires_at;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_pano_expiry on public.panolar;
create trigger guard_pano_expiry
before insert or update on public.panolar
for each row execute function public.guard_pano_expiry();

-- p_days: kac gun gorunsun (1-3650). p_forever = true ise suresiz.
-- p_days null ve p_forever false ise normal sureye doner.
create or replace function public.set_pano_expiry(p_pano_id uuid, p_days integer default null, p_forever boolean default false)
returns timestamptz
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  result timestamptz;
begin
  if not public.is_current_user_admin() then
    raise exception 'admin_required';
  end if;

  if p_days is not null and (p_days < 1 or p_days > 3650) then
    raise exception 'pano_days_out_of_range';
  end if;

  update public.panolar pano
  set expires_at = case
    when p_forever then 'infinity'::timestamptz
    when p_days is null then null
    else pano.created_at + make_interval(days => p_days)
  end
  where pano.id = p_pano_id
  returning pano.expires_at into result;

  if not found then
    raise exception 'pano_not_found';
  end if;

  return result;
end;
$$;

revoke all on function public.set_pano_expiry(uuid, integer, boolean) from public, anon;
grant execute on function public.set_pano_expiry(uuid, integer, boolean) to authenticated;

-- =====================================================================
-- 2) PANO SERISI
-- Istanbul gunune gore pano paylasilan gunler. Pano silinse bile gun kalir.
-- Her takvim ayinda 1 gun kacirma hakki var; ayni ayda 2. kacirma seriyi bitirir.
-- =====================================================================

create table if not exists public.pano_streak_days (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  primary key (user_id, day)
);

alter table public.pano_streak_days enable row level security;
revoke all on table public.pano_streak_days from public, anon, authenticated;

create table if not exists public.pano_streak_rewards (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  streak_start date not null,
  milestone integer not null,
  amount integer not null check (amount > 0),
  earned_at timestamptz not null default now(),
  claimed_at timestamptz,
  unique (user_id, streak_start, milestone)
);

create index if not exists pano_streak_rewards_user_idx
  on public.pano_streak_rewards (user_id, claimed_at);

alter table public.pano_streak_rewards enable row level security;
revoke all on table public.pano_streak_rewards from public, anon, authenticated;

drop policy if exists "Users can view own streak rewards" on public.pano_streak_rewards;
create policy "Users can view own streak rewards"
on public.pano_streak_rewards
for select
to authenticated
using (auth.uid() = user_id);

grant select on public.pano_streak_rewards to authenticated;

-- Odul kademeleri
create or replace function public.pano_streak_milestones()
returns table (milestone integer, amount integer)
language sql
immutable
as $$
  values (20, 50), (50, 100), (100, 300), (200, 700)
$$;

-- Bir panonun sahibini bul (user_id yoksa e-postadan)
create or replace function public.pano_owner_id(p_user_id uuid, p_email text)
returns uuid
language sql
stable
security definer
set search_path = public, auth
as $$
  select coalesce(
    p_user_id,
    (select profile.id from public.profiles profile where lower(profile.email) = lower(p_email) limit 1)
  )
$$;

revoke all on function public.pano_owner_id(uuid, text) from public, anon, authenticated;

-- Seriyi bastan sona (ileri dogru) hesaplar.
create or replace function public.compute_pano_streak(
  p_user_id uuid,
  out streak integer,
  out streak_start date,
  out last_day date,
  out today_posted boolean,
  out month_freeze_used boolean
)
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  today date := (now() at time zone 'Europe/Istanbul')::date;
  used_months text[] := '{}';
  prev date := null;
  missed date;
  broken boolean;
  row_day date;
begin
  streak := 0;
  streak_start := null;
  today_posted := false;

  for row_day in
    select streak_day.day
    from public.pano_streak_days streak_day
    where streak_day.user_id = p_user_id
      and streak_day.day <= today
    order by streak_day.day asc
  loop
    if prev is not null then
      broken := false;
      missed := prev + 1;
      while missed < row_day loop
        if to_char(missed, 'YYYY-MM') = any(used_months) then
          broken := true;
          exit;
        end if;
        used_months := used_months || to_char(missed, 'YYYY-MM');
        missed := missed + 1;
      end loop;

      if broken then
        streak := 0;
        streak_start := null;
      end if;
    end if;

    streak := streak + 1;
    if streak_start is null then
      streak_start := row_day;
    end if;
    prev := row_day;
  end loop;

  last_day := prev;

  if prev is not null then
    today_posted := prev = today;
    -- Bugun henuz bitmedigi icin bugune kadar (dun dahil) kacirilan gunler
    missed := prev + 1;
    while missed < today loop
      if to_char(missed, 'YYYY-MM') = any(used_months) then
        streak := 0;
        streak_start := null;
        exit;
      end if;
      used_months := used_months || to_char(missed, 'YYYY-MM');
      missed := missed + 1;
    end loop;
  end if;

  month_freeze_used := to_char(today, 'YYYY-MM') = any(used_months);
end;
$$;

revoke all on function public.compute_pano_streak(uuid) from public, anon, authenticated;

-- Ulasilan kademeler icin odul kaydi olusturur ve bildirim gonderir.
create or replace function public.award_pano_streak_rewards(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  current_streak record;
  milestone_row record;
  inserted_id bigint;
  recipient text;
  created_count integer := 0;
begin
  select * into current_streak from public.compute_pano_streak(p_user_id);

  if current_streak.streak_start is null or current_streak.streak < 20 then
    return 0;
  end if;

  for milestone_row in select * from public.pano_streak_milestones() loop
    if current_streak.streak >= milestone_row.milestone then
      inserted_id := null;
      insert into public.pano_streak_rewards (user_id, streak_start, milestone, amount)
      values (p_user_id, current_streak.streak_start, milestone_row.milestone, milestone_row.amount)
      on conflict (user_id, streak_start, milestone) do nothing
      returning id into inserted_id;

      if inserted_id is not null then
        created_count := created_count + 1;
        select profile.email into recipient from public.profiles profile where profile.id = p_user_id;
        if recipient is not null then
          insert into public.notifications (recipient_email, actor_username, type, book_title, is_read)
          values (
            recipient,
            'KitapLab',
            'streak_reward',
            milestone_row.milestone || U&' g\00FCnl\00FCk pano serisi: ' || milestone_row.amount || ' LabCoin',
            false
          );
        end if;
      end if;
    end if;
  end loop;

  return created_count;
end;
$$;

revoke all on function public.award_pano_streak_rewards(uuid) from public, anon, authenticated;

-- Yeni pano -> gunu kaydet, odulleri kontrol et
create or replace function public.record_pano_streak_day()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  owner_id uuid;
  new_day boolean := false;
begin
  owner_id := public.pano_owner_id(new.user_id, new.user_email);
  if owner_id is null then
    return new;
  end if;

  insert into public.pano_streak_days (user_id, day)
  values (owner_id, (coalesce(new.created_at, now()) at time zone 'Europe/Istanbul')::date)
  on conflict do nothing
  returning true into new_day;

  if coalesce(new_day, false) then
    perform public.award_pano_streak_rewards(owner_id);
  end if;

  return new;
end;
$$;

drop trigger if exists record_pano_streak_day on public.panolar;
create trigger record_pano_streak_day
after insert on public.panolar
for each row execute function public.record_pano_streak_day();

-- Gecmis panolardan (silinenler dahil) gunleri doldur
insert into public.pano_streak_days (user_id, day)
select distinct source.owner_id, source.day
from (
  select public.pano_owner_id(pano.user_id, pano.user_email) as owner_id,
         (pano.created_at at time zone 'Europe/Istanbul')::date as day
  from public.panolar pano
) source
where source.owner_id is not null
  and exists (select 1 from auth.users u where u.id = source.owner_id)
on conflict do nothing;

do $$
begin
  if to_regclass('public.pano_daily_usage') is not null then
    execute $sql$
      insert into public.pano_streak_days (user_id, day)
      select distinct source.owner_id, source.day
      from (
        select public.pano_owner_id(null, usage.user_email) as owner_id,
               (usage.counted_at at time zone 'Europe/Istanbul')::date as day
        from public.pano_daily_usage usage
      ) source
      where source.owner_id is not null
        and exists (select 1 from auth.users u where u.id = source.owner_id)
      on conflict do nothing
    $sql$;
  end if;
end;
$$;

-- Profilde herkesin gordugu seri sayisi
create or replace function public.get_pano_streak(p_user_id uuid)
returns integer
language sql
stable
security definer
set search_path = public, auth
as $$
  select coalesce((select streak from public.compute_pano_streak(p_user_id)), 0)
$$;

revoke all on function public.get_pano_streak(uuid) from public;
grant execute on function public.get_pano_streak(uuid) to anon, authenticated;

-- Ana sayfa karti: kendi serin, hakkin, siradaki odul, alinmayi bekleyen oduller
create or replace function public.get_my_pano_streak()
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  actor_id uuid := auth.uid();
  current_streak record;
  next_row record;
  pending jsonb;
begin
  if actor_id is null then
    raise exception 'Authentication is required.';
  end if;

  perform public.award_pano_streak_rewards(actor_id);

  select * into current_streak from public.compute_pano_streak(actor_id);

  select milestone_row.milestone, milestone_row.amount
  into next_row
  from public.pano_streak_milestones() milestone_row
  where milestone_row.milestone > current_streak.streak
  order by milestone_row.milestone
  limit 1;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', reward.id,
    'milestone', reward.milestone,
    'amount', reward.amount,
    'earned_at', reward.earned_at
  ) order by reward.earned_at), '[]'::jsonb)
  into pending
  from public.pano_streak_rewards reward
  where reward.user_id = actor_id
    and reward.claimed_at is null;

  return jsonb_build_object(
    'streak', current_streak.streak,
    'streak_start', current_streak.streak_start,
    'today_posted', current_streak.today_posted,
    'month_freeze_used', current_streak.month_freeze_used,
    'next_milestone', next_row.milestone,
    'next_reward', next_row.amount,
    'pending', pending
  );
end;
$$;

revoke all on function public.get_my_pano_streak() from public, anon;
grant execute on function public.get_my_pano_streak() to authenticated;

-- Odulu al: LabCoin cuzdana eklenir
create or replace function public.claim_pano_streak_reward(p_reward_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  actor_id uuid := auth.uid();
  reward_row public.pano_streak_rewards%rowtype;
  new_balance integer;
begin
  if actor_id is null then
    raise exception 'Authentication is required.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('streak:' || actor_id::text, 0));

  select * into reward_row
  from public.pano_streak_rewards reward
  where reward.id = p_reward_id
    and reward.user_id = actor_id
  for update;

  if not found then
    raise exception 'streak_reward_not_found';
  end if;

  if reward_row.claimed_at is not null then
    raise exception 'streak_reward_already_claimed';
  end if;

  update public.pano_streak_rewards
  set claimed_at = now()
  where id = reward_row.id;

  insert into public.labcoin_wallets (user_id, balance)
  values (actor_id, reward_row.amount)
  on conflict (user_id) do update
    set balance = public.labcoin_wallets.balance + excluded.balance,
        updated_at = now()
  returning balance into new_balance;

  return jsonb_build_object('ok', true, 'amount', reward_row.amount, 'balance', new_balance);
end;
$$;

revoke all on function public.claim_pano_streak_reward(bigint) from public, anon;
grant execute on function public.claim_pano_streak_reward(bigint) to authenticated;

-- =====================================================================
-- 3) ROZET SAYACLARI: paylasilan alinti ve pano sayisi
-- =====================================================================

create or replace function public.get_profile_activity_counts(p_user_id uuid)
returns table (quote_count integer, pano_count integer)
language sql
stable
security definer
set search_path = public, auth
as $$
  select
    (select count(*)::integer from public.book_quotes quote where quote.user_id = p_user_id),
    (select count(*)::integer
     from public.panolar pano
     where pano.user_id = p_user_id
        or lower(pano.user_email) = lower((select profile.email from public.profiles profile where profile.id = p_user_id)))
$$;

revoke all on function public.get_profile_activity_counts(uuid) from public;
grant execute on function public.get_profile_activity_counts(uuid) to anon, authenticated;

commit;
