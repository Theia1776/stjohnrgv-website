-- =============================================================
-- Recipe announcements: people who want an email when new recipes
-- are posted to An Orthodox Table.
--
-- One row per email address. A row is removed from the mailing list
-- by setting unsubscribed_at (not by deleting), so signing up again
-- simply clears it. Writes go through the service-role key in
-- functions/api/recipes/subscribe.ts. Nothing reads this table from
-- the browser, so anon and authenticated get nothing.
--
-- Idempotent — safe to re-apply. Applied by hand in the Supabase SQL
-- editor, like the others.
-- =============================================================

create table if not exists public.recipe_subscribers (
  email           text        primary key,
  subscribed_at   timestamptz not null default now(),
  unsubscribed_at timestamptz
);

alter table public.recipe_subscribers enable row level security;

grant all on table public.recipe_subscribers to service_role;
