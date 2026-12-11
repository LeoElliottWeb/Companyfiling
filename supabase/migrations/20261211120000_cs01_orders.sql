-- Orders for confirmation statement filings.
--
-- One row per attempt to buy a filing for a company and a confirmation date. The
-- amount is fixed here, at the moment the order is created, from the price the server
-- read; the browser never supplies it.
--
-- Row Level Security is on with NO policies: only the service role (the API functions)
-- can read or write this table. Apply this migration before deploying the Phase 1B code.

create table if not exists public.cs01_orders (
  id uuid primary key default gen_random_uuid(),
  company_number text not null,
  email text not null,
  confirmation_date date not null,
  amount_total_pence integer not null,
  statutory_fee_pence integer not null,
  service_fee_pence integer not null,
  stripe_session_id text unique,
  payment_status text not null default 'pending' check (payment_status in ('pending','paid','refunded','expired')),
  filing_status text not null default 'not_submitted' check (filing_status in ('not_submitted','submitted','accepted','rejected')),
  filing_reference text,
  filing_mode text,               -- 'live' | 'test' as reported by the filing backend
  rejection_reason text,          -- raw reason, staff-only
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  submitted_at timestamptz,
  decided_at timestamptz
);

create index if not exists cs01_orders_company_idx on public.cs01_orders (company_number, confirmation_date);

alter table public.cs01_orders enable row level security;
