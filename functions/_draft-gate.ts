/**
 * Draft gate for guide pages Fr. Antonios is still writing.
 *
 * The public address (/orthodox-vs-catholic/) shows the "Coming soon"
 * page. A signed-in admin who opens that same address is shown the
 * real draft (built at /preview/...) instead, so Father can keep
 * working from the links he already has. Everyone else, signed in or
 * not, sees Coming soon.
 *
 * Underscore-prefixed so Cloudflare does not treat it as a route.
 */

import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "../src/lib/supabase";
import { verifySession, withSessionCookies } from "../src/lib/session.ts";

interface Env {
  SUPABASE_SERVICE_ROLE_KEY: string;
  ASSETS: { fetch: (request: Request | URL | string) => Promise<Response> };
}

interface PagesContext {
  request: Request;
  env: Env;
  next: () => Promise<Response>;
}

export async function draftGate(context: PagesContext, previewPath: string): Promise<Response> {
  try {
    const session = await verifySession(context.request);
    if (session.user && context.env.SUPABASE_SERVICE_ROLE_KEY) {
      const admin = createClient(SUPABASE_URL, context.env.SUPABASE_SERVICE_ROLE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });
      const { data: me } = await admin.from("profiles").select("role").eq("id", session.user.id).single();
      if (me?.role === "admin") {
        const url = new URL(context.request.url);
        url.pathname = previewPath;
        const asset = await context.env.ASSETS.fetch(new Request(url.toString(), { method: "GET" }));
        if (asset.ok) {
          const headers = new Headers(asset.headers);
          headers.set("Cache-Control", "private, no-store");
          return withSessionCookies(
            new Response(asset.body, { status: 200, headers }),
            session.refreshedCookies,
          );
        }
      }
    }
  } catch {
    // Anything unexpected: fall through to the public page.
  }
  return context.next();
}
