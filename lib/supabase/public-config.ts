import { assertLocalSupabaseApiUrl } from "@/lib/config/cms-test-environment";

export type SupabasePublicConfig = {
  url: string;
  anonKey: string;
};

export function getSupabasePublicConfig(): SupabasePublicConfig | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (process.env.NEXT_PUBLIC_CMS_TEST_MODE === "1") {
    if (!url || !anonKey) {
      throw new Error(
        "CMS test mode requires NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.",
      );
    }
    assertLocalSupabaseApiUrl(url);
  }
  if (!url || !anonKey) return null;
  return { url, anonKey };
}
