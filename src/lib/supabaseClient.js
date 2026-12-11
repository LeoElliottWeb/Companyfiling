// The browser's Supabase client, used for one thing only: signing in with a one-time
// code, and reading the access token that proves who the caller is.
//
// The URL and the publishable key are configuration, not secrets -- but they still come
// from the environment, never from a literal in this repository.
//
// Rows are never read or written from here. Data goes through /api/portal.

import { createClient } from '@supabase/supabase-js';

const url = String(import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
const anonKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

export const supabaseUrl = url;
export const supabasePublishableKey = anonKey;
export const isAuthConfigured = Boolean(url && anonKey);

export const supabase = isAuthConfigured
    ? createClient(url, anonKey, {
          auth: {
              persistSession: true,
              autoRefreshToken: true,
              detectSessionInUrl: true,
              storageKey: 'cf_auth',
          },
      })
    : null;

/**
 * Headers for the Supabase Edge Functions that are still called from the browser.
 * Phase 2 moves the filing call behind /api/portal?action=file; until then these three
 * functions keep their existing contract.
 */
export function supabaseFunctionHeaders() {
    return {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
        'Content-Type': 'application/json',
    };
}

/** The current access token, or null when signed out. */
export async function getAccessToken() {
    if (!supabase) return null;
    const { data } = await supabase.auth.getSession();
    return data?.session?.access_token ?? null;
}
