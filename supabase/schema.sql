-- ============================================================================
-- AlphaDesk (alpha.mukisoft.tech) — Production Supabase PostgreSQL Schema
-- ============================================================================
-- Idempotent migration script: safe to paste and re-run in Supabase SQL Editor.
-- Includes:
--   1. Core tables: profiles, stocks, watchlists, price_alerts, model_runs
--   2. Performance indexes (B-tree + GIN)
--   3. Triggers: auto-update updated_at, auto-provision profile on signup,
--      and protection against client-side privilege/subscription escalation
--   4. Row Level Security (RLS) policies
--   5. Supabase Realtime publication for stocks & price_alerts
-- ============================================================================

-- Extensions
create extension if not exists "pgcrypto";

-- ============================================================================
-- 1. UTILITY TRIGGER FUNCTIONS
-- ============================================================================

create or replace function public.handle_updated_at()
returns trigger
language plpgsql
as $$
begin
    new.updated_at = timezone('utc', now());
    return new;
end;
$$;

-- ============================================================================
-- 2. TABLES
-- ============================================================================

-- 2.1 User Profiles (linked 1:1 with auth.users)
create table if not exists public.profiles (
    id uuid primary key references auth.users (id) on delete cascade,
    email text unique,
    full_name text,
    role text not null default 'user' check (role in ('user', 'admin', 'super_admin', 'analyst')),
    is_pro boolean not null default false,
    pro_expires_at timestamptz,
    is_suspended boolean not null default false,
    daily_analyses_count integer not null default 0 check (daily_analyses_count >= 0),
    last_analysis_date date,
    paddle_customer_id text,
    paddle_subscription_id text,
    subscription_status text not null default 'inactive' check (
        subscription_status in ('inactive', 'trialing', 'active', 'past_due', 'paused', 'canceled', 'suspended')
    ),
    created_at timestamptz not null default timezone('utc', now()),
    updated_at timestamptz not null default timezone('utc', now())
);

-- Idempotent column & constraint upgrades for existing deployments
alter table public.profiles add column if not exists pro_expires_at timestamptz;
alter table public.profiles add column if not exists is_suspended boolean not null default false;
alter table public.profiles add column if not exists daily_analyses_count integer not null default 0;
alter table public.profiles add column if not exists last_analysis_date date;

do $$
begin
    alter table public.profiles drop constraint if exists profiles_role_check;
    alter table public.profiles add constraint profiles_role_check
        check (role in ('user', 'admin', 'super_admin', 'analyst'));

    alter table public.profiles drop constraint if exists profiles_subscription_status_check;
    alter table public.profiles add constraint profiles_subscription_status_check
        check (subscription_status in ('inactive', 'trialing', 'active', 'past_due', 'paused', 'canceled', 'suspended'));
exception when others then
    null;
end;
$$;

-- 2.2 Analyzed US Stocks (public read for SEO pages & screener)
create table if not exists public.stocks (
    ticker text primary key,
    company_name text not null,
    sector text not null,
    industry text,
    current_price numeric(14, 4),
    change_percent numeric(8, 4),
    volume bigint,
    market_cap numeric(20, 2),
    confluence_score integer check (confluence_score between 0 and 100),
    ml_bullish_prob numeric(6, 4) check (ml_bullish_prob between 0 and 1),
    signal_label text check (
        signal_label in ('STRONG BUY', 'BUY', 'HOLD', 'SELL', 'STRONG SELL')
    ),
    support_level numeric(14, 4),
    resistance_level numeric(14, 4),
    pivot_point numeric(14, 4),
    indicators_json jsonb not null default '{}'::jsonb,
    executive_summary text,
    updated_at timestamptz not null default timezone('utc', now())
);

-- 2.3 User Watchlists
create table if not exists public.watchlists (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.profiles (id) on delete cascade,
    ticker text not null references public.stocks (ticker) on delete cascade,
    created_at timestamptz not null default timezone('utc', now()),
    constraint watchlists_user_ticker_unique unique (user_id, ticker)
);

-- 2.4 User Price Alerts
create table if not exists public.price_alerts (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.profiles (id) on delete cascade,
    ticker text not null references public.stocks (ticker) on delete cascade,
    target_price numeric(14, 4) not null check (target_price > 0),
    condition text not null check (
        condition in ('above', 'below', 'crosses_above', 'crosses_below')
    ),
    is_triggered boolean not null default false,
    triggered_at timestamptz,
    created_at timestamptz not null default timezone('utc', now())
);

-- 2.5 ML Model Training Runs (audit & transparency log)
create table if not exists public.model_runs (
    id uuid primary key default gen_random_uuid(),
    model_name text not null,
    version text not null,
    accuracy numeric(6, 4),
    precision_score numeric(6, 4),
    recall_score numeric(6, 4),
    roc_auc numeric(6, 4),
    samples_count integer check (samples_count >= 0),
    trained_at timestamptz not null default timezone('utc', now())
);

-- 2.6 Promo Coupons (managed by Admin / Super Admin)
create table if not exists public.promo_coupons (
    id uuid primary key default gen_random_uuid(),
    code text not null unique,
    discount_percent integer not null check (discount_percent between 1 and 100),
    max_uses integer check (max_uses is null or max_uses > 0),
    used_count integer not null default 0 check (used_count >= 0),
    expires_at timestamptz,
    is_active boolean not null default true,
    created_at timestamptz not null default timezone('utc', now()),
    updated_at timestamptz not null default timezone('utc', now())
);

-- 2.7 Platform Settings (key-value config readable by frontend, writable by service_role)
create table if not exists public.platform_settings (
    key text primary key,
    value text not null,
    description text,
    updated_at timestamptz not null default timezone('utc', now())
);

-- Seed default settings idempotently
insert into public.platform_settings (key, value, description)
values
    ('free_daily_analysis_limit', '3', 'Daily full stock analyses allowed for logged-in Free users'),
    ('pro_monthly_price', '19', 'Monthly price in USD displayed for AlphaDesk Pro'),
    ('maintenance_mode', 'false', 'Enable maintenance notice banner across platform'),
    ('support_email', 'support@alpha.mukisoft.tech', 'Primary customer support contact email')
on conflict (key) do nothing;

-- ============================================================================
-- 3. INDEXES
-- ============================================================================

-- profiles
create index if not exists idx_profiles_paddle_customer_id
    on public.profiles (paddle_customer_id)
    where paddle_customer_id is not null;

create index if not exists idx_profiles_paddle_subscription_id
    on public.profiles (paddle_subscription_id)
    where paddle_subscription_id is not null;

create index if not exists idx_profiles_is_pro
    on public.profiles (is_pro);

-- stocks
create index if not exists idx_stocks_sector
    on public.stocks (sector);

create index if not exists idx_stocks_signal_label
    on public.stocks (signal_label);

create index if not exists idx_stocks_confluence_score_desc
    on public.stocks (confluence_score desc nulls last);

create index if not exists idx_stocks_ml_bullish_prob_desc
    on public.stocks (ml_bullish_prob desc nulls last);

create index if not exists idx_stocks_market_cap_desc
    on public.stocks (market_cap desc nulls last);

create index if not exists idx_stocks_updated_at_desc
    on public.stocks (updated_at desc);

create index if not exists idx_stocks_indicators_gin
    on public.stocks using gin (indicators_json);

-- watchlists
create index if not exists idx_watchlists_user_id
    on public.watchlists (user_id);

create index if not exists idx_watchlists_ticker
    on public.watchlists (ticker);

-- price_alerts
create index if not exists idx_price_alerts_user_id_active
    on public.price_alerts (user_id, is_triggered, created_at desc);

create index if not exists idx_price_alerts_ticker_active
    on public.price_alerts (ticker)
    where is_triggered = false;

-- model_runs
create index if not exists idx_model_runs_trained_at_desc
    on public.model_runs (trained_at desc);

-- ============================================================================
-- 4. TRIGGERS
-- ============================================================================

-- 4.1 Auto-maintain updated_at
drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
    before update on public.profiles
    for each row
    execute function public.handle_updated_at();

drop trigger if exists trg_stocks_updated_at on public.stocks;
create trigger trg_stocks_updated_at
    before update on public.stocks
    for each row
    execute function public.handle_updated_at();

-- 4.2 Auto-create profile row when a new auth user signs up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    insert into public.profiles (id, email, full_name)
    values (
        new.id,
        new.email,
        coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name')
    )
    on conflict (id) do update
    set
        email = coalesce(excluded.email, public.profiles.email),
        full_name = coalesce(excluded.full_name, public.profiles.full_name),
        updated_at = timezone('utc', now());
    return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
    after insert on auth.users
    for each row
    execute function public.handle_new_user();

-- 4.3 Prevent authenticated users from escalating their own role, suspension, or billing status
create or replace function public.protect_profile_billing_fields()
returns trigger
language plpgsql
as $$
begin
    if coalesce(auth.role(), '') <> 'service_role' then
        new.role = old.role;
        new.is_pro = old.is_pro;
        new.pro_expires_at = old.pro_expires_at;
        new.is_suspended = old.is_suspended;
        new.paddle_customer_id = old.paddle_customer_id;
        new.paddle_subscription_id = old.paddle_subscription_id;
        new.subscription_status = old.subscription_status;
    end if;
    return new;
end;
$$;

drop trigger if exists trg_promo_coupons_updated_at on public.promo_coupons;
create trigger trg_promo_coupons_updated_at
    before update on public.promo_coupons
    for each row
    execute function public.handle_updated_at();

drop trigger if exists trg_platform_settings_updated_at on public.platform_settings;
create trigger trg_platform_settings_updated_at
    before update on public.platform_settings
    for each row
    execute function public.handle_updated_at();

-- Promote permanent super_admin automatically if present on signup
create or replace function public.ensure_owner_super_admin()
returns trigger
language plpgsql
as $$
begin
    if lower(coalesce(new.email, '')) = 'mukituislamnishat@gmail.com' then
        new.role = 'super_admin';
        new.is_pro = true;
        new.subscription_status = 'active';
    end if;
    return new;
end;
$$;

drop trigger if exists trg_profiles_owner_super_admin on public.profiles;
create trigger trg_profiles_owner_super_admin
    before insert or update on public.profiles
    for each row
    execute function public.ensure_owner_super_admin();

drop trigger if exists trg_profiles_protect_billing on public.profiles;
create trigger trg_profiles_protect_billing
    before update on public.profiles
    for each row
    execute function public.protect_profile_billing_fields();

-- ============================================================================
-- 5. ROW LEVEL SECURITY (RLS)
-- ============================================================================

alter table public.profiles enable row level security;
alter table public.stocks enable row level security;
alter table public.watchlists enable row level security;
alter table public.price_alerts enable row level security;
alter table public.model_runs enable row level security;
alter table public.promo_coupons enable row level security;
alter table public.platform_settings enable row level security;

-- 5.6 promo_coupons policies (service_role manages; no anon enumeration)
drop policy if exists "Service role manages promo coupons" on public.promo_coupons;
create policy "Service role manages promo coupons"
    on public.promo_coupons
    for all
    to service_role
    using (true)
    with check (true);

-- 5.7 platform_settings policies (public read for non-sensitive limits/prices; service_role writes)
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

-- 5.1 profiles policies
drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile"
    on public.profiles
    for select
    to authenticated
    using (auth.uid() = id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
    on public.profiles
    for update
    to authenticated
    using (auth.uid() = id)
    with check (auth.uid() = id);

drop policy if exists "Service role has full access to profiles" on public.profiles;
create policy "Service role has full access to profiles"
    on public.profiles
    for all
    to service_role
    using (true)
    with check (true);

-- 5.2 stocks policies (public read for SEO & marketing screener; service_role writes)
drop policy if exists "Public read access to stocks" on public.stocks;
create policy "Public read access to stocks"
    on public.stocks
    for select
    to anon, authenticated
    using (true);

drop policy if exists "Service role manages stocks" on public.stocks;
create policy "Service role manages stocks"
    on public.stocks
    for all
    to service_role
    using (true)
    with check (true);

-- 5.3 watchlists policies (strictly user-scoped)
drop policy if exists "Users can view own watchlists" on public.watchlists;
create policy "Users can view own watchlists"
    on public.watchlists
    for select
    to authenticated
    using (auth.uid() = user_id);

drop policy if exists "Users can add to own watchlists" on public.watchlists;
create policy "Users can add to own watchlists"
    on public.watchlists
    for insert
    to authenticated
    with check (auth.uid() = user_id);

drop policy if exists "Users can remove from own watchlists" on public.watchlists;
create policy "Users can remove from own watchlists"
    on public.watchlists
    for delete
    to authenticated
    using (auth.uid() = user_id);

drop policy if exists "Service role manages watchlists" on public.watchlists;
create policy "Service role manages watchlists"
    on public.watchlists
    for all
    to service_role
    using (true)
    with check (true);

-- 5.4 price_alerts policies (strictly user-scoped)
drop policy if exists "Users can view own price alerts" on public.price_alerts;
create policy "Users can view own price alerts"
    on public.price_alerts
    for select
    to authenticated
    using (auth.uid() = user_id);

drop policy if exists "Users can create own price alerts" on public.price_alerts;
create policy "Users can create own price alerts"
    on public.price_alerts
    for insert
    to authenticated
    with check (auth.uid() = user_id);

drop policy if exists "Users can update own price alerts" on public.price_alerts;
create policy "Users can update own price alerts"
    on public.price_alerts
    for update
    to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

drop policy if exists "Users can delete own price alerts" on public.price_alerts;
create policy "Users can delete own price alerts"
    on public.price_alerts
    for delete
    to authenticated
    using (auth.uid() = user_id);

drop policy if exists "Service role manages price alerts" on public.price_alerts;
create policy "Service role manages price alerts"
    on public.price_alerts
    for all
    to service_role
    using (true)
    with check (true);

-- 5.5 model_runs policies (public read transparency; service_role writes)
drop policy if exists "Public read access to model runs" on public.model_runs;
create policy "Public read access to model runs"
    on public.model_runs
    for select
    to anon, authenticated
    using (true);

drop policy if exists "Service role manages model runs" on public.model_runs;
create policy "Service role manages model runs"
    on public.model_runs
    for all
    to service_role
    using (true)
    with check (true);

-- ============================================================================
-- 6. SUPABASE REALTIME
-- ============================================================================

do $$
begin
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
        if not exists (
            select 1
            from pg_publication_tables
            where pubname = 'supabase_realtime'
              and schemaname = 'public'
              and tablename = 'stocks'
        ) then
            alter publication supabase_realtime add table public.stocks;
        end if;

        if not exists (
            select 1
            from pg_publication_tables
            where pubname = 'supabase_realtime'
              and schemaname = 'public'
              and tablename = 'price_alerts'
        ) then
            alter publication supabase_realtime add table public.price_alerts;
        end if;
    end if;
end;
$$;
