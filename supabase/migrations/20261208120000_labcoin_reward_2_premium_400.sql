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
