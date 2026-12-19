/**
 * /preview/ holds drafts that are not public yet. Admins can open them;
 * everyone else gets a plain 404, as if the page did not exist.
 */

import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "../../src/lib/supabase";
import { verifySession, withSessionCookies } from "../../src/lib/session.ts";

interface Env {
  SUPABASE_SERVICE_ROLE_KEY: string;
}

export async function onRequest(context: {
  request: Request;
  env: Env;
  next: () => Promise<Response>;
}): Promise<Response> {
  const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  try {
    const session = await verifySession(context.request);
    if (!session.user || !context.env.SUPABASE_SERVICE_ROLE_KEY) return notFound();
    const admin = createClient(SUPABASE_URL, context.env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data: me } = await admin.from("profiles").select("role").eq("id", session.user.id).single();
    if (me?.role !== "admin") return notFound();
    const res = await context.next();
    const headers = new Headers(res.headers);
    headers.set("Cache-Control", "private, no-store");
    return withSessionCookies(new Response(res.body, { status: res.status, headers }), session.refreshedCookies);
  } catch {
    return notFound();
  }
}
