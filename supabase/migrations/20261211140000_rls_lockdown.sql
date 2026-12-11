-- Apply only after the Phase 1A-1C code is live.
--
-- Before these phases the browser read and wrote these tables directly with the
-- publishable key, so Policy-less RLS would have broken the site. After the phases, all
-- access goes through the API functions with the service role, which bypasses RLS, so
-- turning RLS on with NO policies closes the public door without changing behaviour.
--
-- There is deliberately no `create policy` in this file: the anon/publishable key gets
-- nothing, and only the service role (server-side only) can read or write.
--
-- Order matters: deploy the code first, then apply this. See docs/DEPLOY_ORDER.md.

alter table if exists public.companies enable row level security;
alter table if exists public.charges enable row level security;
alter table if exists public.cost enable row level security;
alter table if exists public.transactions enable row level security;
alter table if exists public.users enable row level security;
alter table if exists public.visitors enable row level security;
alter table if exists public.signup_stats enable row level security;
alter table if exists public.confirmation_statements enable row level security;
alter table if exists public.director_verifications enable row level security;

-- Already locked down by 20261211120000_cs01_orders.sql; repeated so that running this
-- file alone still ends in the right state.
alter table if exists public.cs01_orders enable row level security;
