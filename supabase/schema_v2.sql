-- ============================================================================
-- AlphaDesk (alpha.mukisoft.tech) — Supabase Schema Migration v2
-- ============================================================================
-- Clean, idempotent migration script to paste & run in Supabase SQL Editor
-- AFTER running /supabase/schema.sql.
--
-- Upgrades included:
--   1. public.profiles columns: pro_expires_at, is_suspended,
--      daily_analyses_count, daily_analyses_date
--   2. Role & subscription_status constraints supporting 'super_admin' and
--      'lifetime_super_admin'
--   3. Permanent auto-promotion of mukituislamnishat@gmail.com to super_admin
--      (existing row UPDATE + BEFORE INSERT OR UPDATE trigger)
--   4. Updated protect_profile_billing_fields() trigger cooperating cleanly
--      with service_role and auto_promote_super_admin()
--   5. public.coupons table + RLS (public SELECT on active coupons)
--   6. public.platform_settings table + defaults + RLS (public SELECT)
-- ============================================================================

create extension if not exists "pgcrypto";

-- ============================================================================
-- 1. UPGRADE public.profiles
-- ============================================================================

alter table public.profiles
    add column if not exists pro_expires_at timestamptz,
    add column if not exists is_suspended boolean not null default false,
    add column if not exists daily_analyses_count int not null default 0,
    add column if not exists daily_analyses_date date not null default CURRENT_DATE;

-- Ensure daily_analyses_count is non-negative
do $$
begin
    if not exists (
        select 1 from pg_constraint
        where conname = 'profiles_daily_analyses_count_check'
          and conrelid = 'public.profiles'::regclass
    ) then
        alter table public.profiles
            add constraint profiles_daily_analyses_count_check
            check (daily_analyses_count >= 0);
    end if;
end;
$$;

-- Update role CHECK constraint to allow 'user', 'admin', 'super_admin' (and 'analyst')
do $$
begin
    alter table public.profiles drop constraint if exists profiles_role_check;
    alter table public.profiles
        add constraint profiles_role_check
        check (role in ('user', 'admin', 'super_admin', 'analyst'));
end;
$$;

-- Update subscription_status CHECK constraint to allow 'suspended' and 'lifetime_super_admin'
do $$
begin
    alter table public.profiles drop constraint if exists profiles_subscription_status_check;
    alter table public.profiles
        add constraint profiles_subscription_status_check
        check (
            subscription_status in (
                'inactive',
                'trialing',
                'active',
                'past_due',
                'paused',
                'canceled',
                'suspended',
                'lifetime_super_admin'
            )
        );
end;
$$;

create index if not exists idx_profiles_role on public.profiles (role);
create index if not exists idx_profiles_pro_expires_at
    on public.profiles (pro_expires_at)
    where pro_expires_at is not null;

-- ============================================================================
-- 2. SECURITY & AUTO-PROMOTION TRIGGERS ON public.profiles
-- ============================================================================
-- Drop legacy trigger names if present to avoid duplicate execution order issues
drop trigger if exists trg_profiles_protect_billing on public.profiles;
drop trigger if exists trg_profiles_owner_super_admin on public.profiles;
drop trigger if exists trg_profiles_01_protect_billing on public.profiles;
drop trigger if exists trg_profiles_02_auto_promote_super_admin on public.profiles;

-- Runs FIRST (01): prevents non-service_role clients from altering email, role,
-- billing, suspension, or daily free quota fields. Uses OLD.email (never NEW.email)
-- to eliminate privilege escalation via self-update.
create or replace function public.protect_profile_billing_fields()
returns trigger
language plpgsql
as $$
begin
    if coalesce(auth.role(), '') <> 'service_role' then
        new.email = old.email;
        new.role = old.role;
        new.is_pro = old.is_pro;
        new.pro_expires_at = old.pro_expires_at;
        new.is_suspended = old.is_suspended;
        new.paddle_customer_id = old.paddle_customer_id;
        new.paddle_subscription_id = old.paddle_subscription_id;
        new.subscription_status = old.subscription_status;
        new.daily_analyses_count = old.daily_analyses_count;
        new.daily_analyses_date = old.daily_analyses_date;
    end if;
    return new;
end;
$$;

-- Runs SECOND (02): permanently enforces super_admin privileges for the owner account.
-- On UPDATE checks OLD.email (never NEW.email) so no user can self-promote by changing email.
create or replace function public.auto_promote_super_admin()
returns trigger
language plpgsql
as $$
begin
    if (TG_OP = 'INSERT' and lower(coalesce(new.email, '')) = 'mukituislamnishat@gmail.com')
       or (TG_OP = 'UPDATE' and lower(coalesce(old.email, '')) = 'mukituislamnishat@gmail.com') then
        new.role = 'super_admin';
        new.is_pro = true;
        new.is_suspended = false;
        new.pro_expires_at = null;
        new.subscription_status = 'lifetime_super_admin';
    end if;
    return new;
end;
$$;

create trigger trg_profiles_01_protect_billing
    before update on public.profiles
    for each row
    execute function public.protect_profile_billing_fields();

create trigger trg_profiles_02_auto_promote_super_admin
    before insert or update on public.profiles
    for each row
    execute function public.auto_promote_super_admin();

-- Promote existing owner row immediately if already registered
update public.profiles
set
    role = 'super_admin',
    is_pro = true,
    is_suspended = false,
    pro_expires_at = null,
    subscription_status = 'lifetime_super_admin',
    updated_at = timezone('utc', now())
where lower(coalesce(email, '')) = 'mukituislamnishat@gmail.com';

-- ============================================================================
-- 3. PROMO COUPONS TABLE (public.coupons)
-- ============================================================================

create table if not exists public.coupons (
    id uuid primary key default gen_random_uuid(),
    code text not null unique,
    discount_percent int not null check (discount_percent between 1 and 100),
    max_uses int check (max_uses is null or max_uses > 0),
    used_count int not null default 0 check (used_count >= 0),
    expires_at timestamptz,
    is_active boolean not null default true,
    created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_coupons_active_code
    on public.coupons (code)
    where is_active = true;

-- ============================================================================
-- 4. PLATFORM SETTINGS TABLE (public.platform_settings)
-- ============================================================================

create table if not exists public.platform_settings (
    key text primary key,
    value text not null,
    description text,
    updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_platform_settings_updated_at on public.platform_settings;
create trigger trg_platform_settings_updated_at
    before update on public.platform_settings
    for each row
    execute function public.handle_updated_at();

-- Seed default platform settings idempotently
insert into public.platform_settings (key, value, description)
values
    ('free_daily_analysis_limit', '3', 'Maximum unique full stock analyses per day for logged-in Free users'),
    ('pro_monthly_price', '19', 'AlphaDesk Pro monthly subscription price in USD'),
    ('maintenance_mode', 'false', 'Toggle platform-wide maintenance notice banner'),
    ('support_email', 'contact@mukisoft.tech', 'Primary customer support contact email')
on conflict (key) do nothing;

-- ============================================================================
-- 5. ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================================

alter table public.coupons enable row level security;
alter table public.platform_settings enable row level security;

-- public.coupons: public SELECT on active coupons only; service_role manages all
drop policy if exists "Public read access to active coupons" on public.coupons;
create policy "Public read access to active coupons"
    on public.coupons
    for select
    to anon, authenticated
    using (is_active = true);

drop policy if exists "Service role manages coupons" on public.coupons;
create policy "Service role manages coupons"
    on public.coupons
    for all
    to service_role
    using (true)
    with check (true);

-- public.platform_settings: public SELECT; service_role manages all
drop policy if exists "Public read access to platform settings" on public.platform_settings;
create policy "Public read access to platform settings"
    on public.platform_settings
    for select
    to anon, authenticated
    using (true);

drop policy if exists "Service role manages platform settings" on public.platform_settings;
create policy "Service role manages platform settings"
    on public.platform_settings
    for all
    to service_role
    using (true)
    with check (true);
