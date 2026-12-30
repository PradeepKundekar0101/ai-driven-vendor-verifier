import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

/** Acts as the signed-in user, so row-level security applies. */
export async function userClient() {
  const jar = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (items) => {
        try {
          for (const { name, value, options } of items) jar.set(name, value, options);
        } catch {
          // Server Components cannot write cookies. proxy.ts already refreshed the session.
        }
      },
    },
  });
}
