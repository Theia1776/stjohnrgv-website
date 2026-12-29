/**
 * Cloudflare Pages Function: POST /api/recipes/subscribe
 *
 * Signs an email address up for, or removes it from, the "new recipes"
 * announcements on An Orthodox Table.
 *
 *   body: { email, action: "subscribe" | "unsubscribe", website? }
 *
 * Open to everyone, signed in or not, the same as reading recipes.
 * `website` is a hidden field real visitors never fill in; a bot that
 * does is quietly answered as if it had worked.
 *
 * Unsubscribing asks only for the address, and always gives the same
 * answer whether or not that address was on the list, so the form
 * cannot be used to check who signed up.
 */

import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "../../../src/lib/supabase";

interface Env {
  SUPABASE_SERVICE_ROLE_KEY: string;
}

const MAX_EMAIL_LEN = 254;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export async function onRequestPost(context: { request: Request; env: Env }): Promise<Response> {
  try {
    if (!context.env.SUPABASE_SERVICE_ROLE_KEY) {
      return jsonResponse({ error: "Server not configured." }, 500);
    }

    let body: Record<string, unknown>;
    try {
      body = await context.request.json();
    } catch {
      return jsonResponse({ error: "Invalid JSON" }, 400);
    }

    // The hidden trap field. Pretend it worked.
    if (typeof body.website === "string" && body.website.trim() !== "") {
      return jsonResponse({ ok: true }, 200);
    }

    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!email || email.length > MAX_EMAIL_LEN || !EMAIL_PATTERN.test(email)) {
      return jsonResponse({ error: "Please enter a valid email address." }, 400);
    }

    const action = body.action === "unsubscribe" ? "unsubscribe" : "subscribe";
    const supabase = createClient(SUPABASE_URL, context.env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });

    if (action === "subscribe") {
      // Signing up again clears an earlier unsubscribe.
      const { error } = await supabase
        .from("recipe_subscribers")
        .upsert({ email, unsubscribed_at: null }, { onConflict: "email" });
      if (error) return jsonResponse({ error: "Could not save that. Please try again." }, 500);
      return jsonResponse({ ok: true, action }, 200);
    }

    // Unsubscribe: mark it, never delete, and say the same thing either way.
    const { error } = await supabase
      .from("recipe_subscribers")
      .update({ unsubscribed_at: new Date().toISOString() })
      .eq("email", email);
    if (error) return jsonResponse({ error: "Could not save that. Please try again." }, 500);
    return jsonResponse({ ok: true, action }, 200);
  } catch (err) {
    console.error("recipes subscribe failed:", err);
    return jsonResponse({ error: "Something went wrong. Please try again." }, 500);
  }
}
