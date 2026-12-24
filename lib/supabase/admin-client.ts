import "server-only";

import { createClient } from "@supabase/supabase-js";
import { assertCmsTestEnvironment } from "@/lib/config/cms-test-environment";

export function createSupabaseAdminClient() {
  if (process.env.CMS_TEST_MODE !== undefined) {
    assertCmsTestEnvironment(process.env);
  }

  const url = process.env.CMS_SUPABASE_URL;
  const secretKey = process.env.CMS_SUPABASE_SECRET_KEY;
  if (!url || !secretKey) {
    throw new Error("CMS Supabase server credentials are not configured.");
  }
  if (secretKey === process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    throw new Error("CMS Supabase server key must not be the public key.");
  }

  return createClient(url, secretKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });
}
