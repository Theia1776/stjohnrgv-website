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
/** Up to this many recipes, every title gets its link. */
const LIST_ALL_UP_TO = 5;
/** Above that: this many titles with links, then this many names only. */
const LINKED_COUNT = 5;
const NAMES_ONLY_COUNT = 5;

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

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Which recipes to show: up to LINKED_COUNT with links, then up to NAMES_ONLY_COUNT names only. */
function choose(recipes: Announced[]): { linked: Announced[]; named: Announced[] } {
  if (recipes.length <= LIST_ALL_UP_TO) return { linked: recipes, named: [] };
  // A random spread, so the same titles are not always the ones featured.
  const shuffled = [...recipes].sort(() => Math.random() - 0.5);
  return {
    linked: shuffled.slice(0, LINKED_COUNT),
    named: shuffled.slice(LINKED_COUNT, LINKED_COUNT + NAMES_ONLY_COUNT),
  };
}

/**
 * The email, in the parish's colors and type. Up to LIST_ALL_UP_TO
 * recipes: every title with its link. More than that: a count, five
 * titles with links, and five names only. Everyone gets the link to the
 * table page, where the fasting and everyday books are.
 */
function buildMessage(recipes: Announced[]): { subject: string; text: string; html: string } {
  const count = recipes.length;
  const subject =
    count === 1
      ? `New recipe on An Orthodox Table: ${recipes[0].title}`
      : `${count} new recipes on An Orthodox Table`;
  const { linked, named } = choose(recipes);
  const bookOf = (r: Announced) => (r.fasting ? "fasting book" : "everyday book");
  const linkOf = (r: Announced) =>
    `${SITE}/table/recipe/?slug=${encodeURIComponent(r.slug)}`;
  const intro =
    count === 1
      ? "A new recipe has been posted to An Orthodox Table."
      : `${count} new recipes have been posted to An Orthodox Table.`;
  const allLinked = count <= LIST_ALL_UP_TO;

  // ---- plain text (the fallback) ----
  const textLines = [intro, ""];
  if (allLinked) {
    textLines.push(...linked.map((r) => `- ${r.title} (${bookOf(r)}): ${linkOf(r)}`));
  } else {
    textLines.push("A few with links:");
    textLines.push(...linked.map((r) => `- ${r.title} (${bookOf(r)}): ${linkOf(r)}`));
    textLines.push("", "And a few more:");
    textLines.push(...named.map((r) => `- ${r.title} (${bookOf(r)})`));
  }
  textLines.push(
    "",
    "The fasting book is open to everyone. The everyday book is for signed-in members of the parish. Either way, start at the table.",
    `${SITE}/table/`,
    "",
    "You're getting this because you asked for new-recipe emails on An Orthodox Table.",
    `To stop getting them, visit ${SITE}/table/ and use Unsubscribe in the box at the bottom.`,
    "",
    "St. John of Kronstadt Orthodox Mission · 39737 Palm Lane Road, Bayview, TX 78566 · (956) 434-6874",
  );
  const text = textLines.join("\n");

  // ---- HTML: the approved layout ----
  const linkedItems = linked
    .map(
      (r) =>
        `<li style="margin:0 0 8px 0;"><a href="${linkOf(r)}" style="color:#32709C;text-decoration:underline;">${escapeHtml(r.title)}</a> <span style="color:#5C6B7A;font-size:15px;">(${bookOf(r)})</span></li>`,
    )
    .join("");
  const namedItems = named
    .map(
      (r) =>
        `<li style="margin:0 0 8px 0;color:#2C3E50;">${escapeHtml(r.title)} <span style="color:#5C6B7A;font-size:15px;">(${bookOf(r)})</span></li>`,
    )
    .join("");
  const listBlocks = allLinked
    ? `<ul style="margin:0 0 24px 0;padding-left:22px;">${linkedItems}</ul>`
    : `<p style="margin:0 0 8px 0;">A few with links:</p>
  <ul style="margin:0 0 20px 0;padding-left:22px;">${linkedItems}</ul>
  <p style="margin:0 0 8px 0;">And a few more:</p>
  <ul style="margin:0 0 24px 0;padding-left:22px;">${namedItems}</ul>`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#FAF7F0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FAF7F0;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#FFFFFF;border:1px solid #E5DFD3;">
<tr><td style="padding:32px 36px 8px 36px;">
  <p style="margin:0;font-family:Cinzel,'Times New Roman',Times,serif;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#7D6232;">St. John of Kronstadt Orthodox Mission</p>
  <h1 style="margin:8px 0 0 0;font-family:Cinzel,'Times New Roman',Times,serif;font-weight:400;font-size:30px;line-height:1.2;color:#2C3E50;">An Orthodox Table</h1>
  <div style="margin-top:16px;width:96px;height:1px;background:#C9A84C;line-height:1px;font-size:1px;">&nbsp;</div>
</td></tr>
<tr><td style="padding:20px 36px 8px 36px;font-family:'Crimson Pro',Georgia,'Times New Roman',Times,serif;font-size:18px;line-height:1.55;color:#2C3E50;">
  <p style="margin:0 0 16px 0;">${escapeHtml(intro)}</p>
  ${listBlocks}
  <p style="margin:0 0 24px 0;">The fasting book is open to everyone. The everyday book is for signed-in members of the parish. Either way, start at the table.</p>
  <table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:#32709C;">
    <a href="${SITE}/table/" style="display:inline-block;padding:12px 22px;font-family:Cinzel,'Times New Roman',Times,serif;font-size:14px;letter-spacing:1.5px;text-transform:uppercase;color:#FFFFFF;text-decoration:none;">Open An Orthodox Table</a>
  </td></tr></table>
</td></tr>
<tr><td style="padding:28px 36px 32px 36px;border-top:1px solid #E5DFD3;font-family:'Crimson Pro',Georgia,'Times New Roman',Times,serif;font-size:14px;line-height:1.5;color:#5C6B7A;">
  <p style="margin:0 0 10px 0;">You're getting this because you asked for new-recipe emails on An Orthodox Table. To stop getting them, visit <a href="${SITE}/table/" style="color:#32709C;">the table page</a> and use Unsubscribe in the box at the bottom.</p>
  <p style="margin:0;">St. John of Kronstadt Orthodox Mission &middot; 39737 Palm Lane Road, Bayview, TX 78566 &middot; (956) 434-6874</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  return { subject, text, html };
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

    const { subject, text, html } = buildMessage(recipes as Announced[]);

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
        html,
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
