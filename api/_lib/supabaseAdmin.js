// The only Supabase client the server uses: the service role, taken from the
// environment, with no fallback to the anon key. If the service role is missing the
// function fails rather than running with fewer privileges than it assumes.

import { createClient } from '@supabase/supabase-js';
import { requireEnv } from './env.js';

let client = null;

export function supabaseAdmin() {
    if (client) return client;

    const url = requireEnv('SUPABASE_URL');
    const serviceRoleKey = requireEnv('SUPABASE_SERVICE_ROLE_KEY');

    client = createClient(url, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        global: { headers: { 'X-Client-Info': 'companyfiling-api' } },
    });
    return client;
}
