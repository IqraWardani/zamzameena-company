import "server-only";

import { createClient } from "@supabase/supabase-js";
import { assertCmsTestEnvironment } from "@/lib/config/cms-test-environment";
import { getSupabasePublicConfig } from "@/lib/supabase/public-config";

export function createSupabaseServerClient() {
  if (process.env.CMS_TEST_MODE !== undefined) {
    assertCmsTestEnvironment(process.env);
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    throw new Error(
      "Supabase Auth is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.",
    );
  }

  return createClient(config.url, config.anonKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });
}
