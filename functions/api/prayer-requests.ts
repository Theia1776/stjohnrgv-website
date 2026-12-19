/**
 * Cloudflare Pages Function: POST /api/prayer-requests
 *
 * Someone sends a name in to be prayed for. Open to anyone — a
 * parishioner who is not signed in, or somebody reading the
 * newsletter on their phone.
 *
 * There is no GET. Nothing here ever reads a prayer request back out:
 * the only way to see this table is the admin route, which checks the
 * role first. A list of who is ill is not something to leave an
 * endpoint for.
 */
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "../../src/lib/supabase";

interface Env {
  SUPABASE_SERVICE_ROLE_KEY: string;
}

const MAX_NAME = 120;
const MAX_NOTE = 1000;
const MAX_NAMES = 40;

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

const clean = (v: unknown, max: number) =>
  typeof v === "string" ? v.trim().slice(0, max) : "";

export async function onRequestPost(context: { request: Request; env: Env }): Promise<Response> {
  if (!context.env.SUPABASE_SERVICE_ROLE_KEY) {
    return jsonResponse({ error: "Server not configured." }, 500);
  }

  let body: Record<string, unknown>;
  try {
    body = await context.request.json();
  } catch {
    return jsonResponse({ error: "Invalid request." }, 400);
  }

  // Page-load time check: a person's browser sends the moment the form
  // appeared; a script posting straight at this address does not. Turns
  // away the cheap kind of spam without a puzzle for real people.
  {
    const shown = typeof body.t === "number" ? body.t : NaN;
    const age = Date.now() - shown;
    if (!(age >= 2000 && age <= 86_400_000)) {
      return jsonResponse({ error: "Please reload the page and try again." }, 400);
    }
  }

  const supabase = createClient(SUPABASE_URL, context.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  // The commemoration page sends lists of names (one row is stored per
  // name, so the admin list and the newsletter work as they always have).
  // The older single-name form sends `name` and `kind`; both are accepted.
  const toNames = (v: unknown) =>
    Array.isArray(v) ? v.map((n) => clean(n, MAX_NAME)).filter(Boolean).slice(0, MAX_NAMES) : [];
  const living = toNames(body.living);
  const departed = toNames(body.departed);
  const single = clean(body.name, MAX_NAME);
  if (single) (body.kind === "departed" ? departed : living).push(single);
  if (living.length + departed.length === 0) {
    return jsonResponse({ error: "Please give a name to pray for." }, 400);
  }
  if (living.length + departed.length > MAX_NAMES) {
    return jsonResponse({ error: `Please send no more than ${MAX_NAMES} names at once.` }, 400);
  }

  // Which Sunday, and the forty-day flag, ride along in the note so the
  // table needs no change and the admin list shows them as it is.
  const noteParts: string[] = [];
  const sunday = typeof body.sunday === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.sunday) ? body.sunday : "";
  if (sunday) {
    const d = new Date(`${sunday}T12:00:00Z`);
    if (!Number.isNaN(d.getTime())) {
      noteParts.push(
        "For Sunday, " +
          d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }) + ".",
      );
    }
  }
  const recent = body.recent_repose === true;
  const userNote = clean(body.note, MAX_NOTE);
  if (userNote) noteParts.push(userNote);

  const requestedBy = clean(body.requested_by, MAX_NAME) || null;
  const contact = clean(body.contact, MAX_NAME) || null;
  // Only an explicit false holds a name out of print. Anything sent
  // before the box existed was understood as yes.
  const inNewsletter = body.in_newsletter !== false;

  const rows = [
    ...living.map((name) => ({ kind: "living", name, note: noteParts.join(" ") || null })),
    ...departed.map((name) => ({
      kind: "departed",
      name,
      note: [recent ? "Fell asleep within the last 40 days." : "", ...noteParts].filter(Boolean).join(" ") || null,
    })),
  ].map((r) => ({ ...r, requested_by: requestedBy, contact, in_newsletter: inNewsletter }));

  const { error } = await supabase.from("prayer_requests").insert(rows);

  if (error) {
    // Say the table is missing plainly, so a migration that hasn't
    // been run reads as that rather than as the form being broken.
    const missing = /prayer_requests/.test(error.message) &&
      /does not exist|schema cache/i.test(error.message);
    return jsonResponse(
      { error: missing ? "The prayer list isn't set up on the server yet." : error.message },
      500,
    );
  }

  // Named back, so it is plain what went in.
  const total = living.length + departed.length;
  const parts: string[] = [];
  if (living.length) parts.push(`${living.length} for health and salvation`);
  if (departed.length) parts.push(`${departed.length} for the repose of the departed`);
  return jsonResponse(
    {
      ok: true,
      message:
        `Thank you. Your ${total === 1 ? "name has" : `${total} names have`} been sent to the priest ` +
        `(${parts.join(" and ")})` +
        (sunday ? ` for the Sunday you chose.` : `.`) +
        (inNewsletter ? ` The names will also go on the parish prayer list in the newsletter.` : ` They will not be printed in the newsletter.`),
    },
    201,
  );
}
