/**
 * Cloudflare Pages Function: POST /api/admin/recipes/announce
 *
 * Emails everyone who asked for "new recipe" announcements about the
 * recipes just posted. Admins only. It is called by the recipes admin
 * page after the admin has confirmed the send, never on its own.
 *
 *   body: { ids: string[] }   the posted recipes to announce
 *
 * Only recipes that are actually posted are included, and only people
 * who have not unsubscribed receive the email. Messages go out the same
 * way the parish mailer sends them: the parish office is the visible
 * To, everyone else is blind-copied in batches under Resend's 50-address
 * limit, so no one sees anyone else's address.
 */

import { verifySession, withSessionCookies } from "../../../../src/lib/session.ts";
import { SUPABASE_URL } from "../../../../src/lib/supabase";
import { sendEmail } from "../../../../src/lib/email";
import { createClient } from "@supabase/supabase-js";

interface Env {
  SUPABASE_SERVICE_ROLE_KEY: string;
  RESEND_API_KEY?: string;
  /** Verified From address, shared with the password-reset email. */
  RESET_EMAIL_FROM?: string;
  PARISH_OFFICE_EMAIL?: string;
}

const SITE = "https://stjohnrgv.org";
const BCC_BATCH_SIZE = 49;
const BATCH_GAP_MS = 600;
const MAX_IDS = 400;
/** Up to this many recipes, the email lists every title with its link. */
const LIST_ALL_UP_TO = 10;
/** Above that, the email gives the count and this many highlights. */
const HIGHLIGHT_COUNT = 5;

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

async function requireAdmin(
  supabase: ReturnType<typeof createClient>,
  userId: string,
): Promise<boolean> {
  const { data } = await supabase.from("profiles").select("role").eq("id", userId).single();
  return data?.role === "admin";
}

interface Announced {
  title: string;
  slug: string;
  fasting: boolean;
}

/**
 * Up to LIST_ALL_UP_TO recipes: every title, each with its link.
 * More than that: the count, a few highlights (titles only, no links),
 * and a pointer to the books. A 300-recipe upload should not turn into
 * 300 links in one email.
 */
function buildMessage(recipes: Announced[]): { subject: string; text: string } {
  const count = recipes.length;
  const subject =
    count === 1
      ? `New recipe on An Orthodox Table: ${recipes[0].title}`
      : `${count} new recipes on An Orthodox Table`;

  const bookOf = (r: Announced) => (r.fasting ? "fasting book" : "everyday book");
  const intro =
    count === 1
      ? "A new recipe has been posted to An Orthodox Table:"
      : `${count} new recipes have been posted to An Orthodox Table.`;

  let listing: string[];
  if (count <= LIST_ALL_UP_TO) {
    listing = recipes.map(
      (r) => `- ${r.title} (${bookOf(r)}): ${SITE}/table/recipe/?slug=${encodeURIComponent(r.slug)}`,
    );
  } else {
    // Highlights: alternate between the two books so both are represented.
    const fasting = recipes.filter((r) => r.fasting);
    const everyday = recipes.filter((r) => !r.fasting);
    const picks: Announced[] = [];
    for (let i = 0; picks.length < HIGHLIGHT_COUNT && (i < fasting.length || i < everyday.length); i++) {
      if (i < fasting.length && picks.length < HIGHLIGHT_COUNT) picks.push(fasting[i]);
      if (i < everyday.length && picks.length < HIGHLIGHT_COUNT) picks.push(everyday[i]);
    }
    listing = [
      "A few of the new ones:",
      ...picks.map((r) => `- ${r.title} (${bookOf(r)})`),
      "",
      `Browse them all in the books: ${SITE}/table/`,
    ];
  }

  const text = [
    intro,
    "",
    ...listing,
    "",
    "Everyday recipes are for signed-in members of the parish. The fasting book is open to everyone.",
    "",
    "You're getting this because you asked for new-recipe emails on An Orthodox Table.",
    `To stop getting them, go to ${SITE}/table/ and use the Unsubscribe option in the box at the bottom of the page.`,
  ].join("\n");

  return { subject, text };
}

export async function onRequestPost(context: { request: Request; env: Env }): Promise<Response> {
  const session = await verifySession(context.request);
  const wrap = (resp: Response) => withSessionCookies(resp, session.refreshedCookies);

  try {
    if (!session.user) return wrap(jsonResponse({ error: "Unauthorized" }, 401));
    if (!context.env.SUPABASE_SERVICE_ROLE_KEY) {
      return wrap(jsonResponse({ error: "Server not configured." }, 500));
    }

    const supabase = createClient(SUPABASE_URL, context.env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    if (!(await requireAdmin(supabase, session.user.id))) {
      return wrap(jsonResponse({ error: "Forbidden" }, 403));
    }

    const apiKey = context.env.RESEND_API_KEY;
    const from = context.env.RESET_EMAIL_FROM;
    if (!apiKey || !from) {
      return wrap(jsonResponse({ error: "Email isn't set up on the server." }, 500));
    }
    const officeAddress = context.env.PARISH_OFFICE_EMAIL || "parishoffice@stjohnrgv.org";

    let payload: Record<string, unknown>;
    try {
      payload = await context.request.json();
    } catch {
      return wrap(jsonResponse({ error: "Invalid JSON" }, 400));
    }
    const ids = Array.isArray(payload.ids)
      ? payload.ids.filter((x): x is string => typeof x === "string")
      : [];
    if (ids.length === 0) return wrap(jsonResponse({ error: "No recipes to announce." }, 400));
    if (ids.length > MAX_IDS) {
      return wrap(jsonResponse({ error: `Announce at most ${MAX_IDS} recipes at a time.` }, 400));
    }

    // Only recipes that are actually posted. A waiting draft never goes out.
    const { data: recipes, error: recipeError } = await supabase
      .from("recipes")
      .select("title, slug, fasting")
      .in("id", ids)
      .eq("published", true)
      .order("title", { ascending: true });
    if (recipeError) return wrap(jsonResponse({ error: recipeError.message }, 500));
    if (!recipes || recipes.length === 0) {
      return wrap(jsonResponse({ error: "None of those recipes is posted." }, 400));
    }

    const { data: subscribers, error: subError } = await supabase
      .from("recipe_subscribers")
      .select("email")
      .is("unsubscribed_at", null);
    if (subError) return wrap(jsonResponse({ error: subError.message }, 500));

    const addresses = (subscribers ?? []).map((s) => s.email as string);
    if (addresses.length === 0) {
      return wrap(jsonResponse({ recipients: 0, batches: 0, failed: 0, announced: recipes.length }, 200));
    }

    const { subject, text } = buildMessage(recipes as Announced[]);

    let batches = 0;
    let failed = 0;
    const failures: string[] = [];
    for (let i = 0; i < addresses.length; i += BCC_BATCH_SIZE) {
      const batch = addresses.slice(i, i + BCC_BATCH_SIZE);
      const result = await sendEmail({
        apiKey,
        from,
        to: officeAddress,
        bcc: batch,
        replyTo: officeAddress,
        subject,
        text,
      });
      if (result.ok) batches++;
      else {
        failed += batch.length;
        failures.push(result.error ?? "unknown error");
      }
      if (i + BCC_BATCH_SIZE < addresses.length) {
        await new Promise((resolve) => setTimeout(resolve, BATCH_GAP_MS));
      }
    }

    return wrap(
      jsonResponse(
        {
          announced: recipes.length,
          recipients: addresses.length - failed,
          batches,
          failed,
          error: failures.length ? failures.join("; ").slice(0, 300) : null,
        },
        200,
      ),
    );
  } catch (err) {
    console.error("recipe announce failed:", err);
    return wrap(
      jsonResponse({ error: err instanceof Error ? err.message : "Internal error" }, 500),
    );
  }
}
