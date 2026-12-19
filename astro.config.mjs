// @ts-check
import { defineConfig } from 'astro/config';

import tailwindcss from '@tailwindcss/vite';
import sitemap from '@astrojs/sitemap';

// https://astro.build/config
export default defineConfig({
  // The old prayer-request address is in newsletters already sent.
  redirects: { "/prayers": "/commemorations/" },
  // `site` is required for the sitemap integration so it can emit
  // absolute URLs (e.g. https://stjohnrgv.org/about/) rather than
  // relative paths. Also benefits canonical URL helpers.
  site: 'https://stjohnrgv.org',
  // Astro 7 removes the space between text and a link that starts on a new
  // line in the source ("on the\n<a>" became "on the<a>"). Keep whitespace as written.
  compressHTML: false,
  integrations: [
    sitemap({
      // Exclude pages that are parishioner-private or have no SEO value.
      // robots.txt also disallows these — belt and suspenders.
      //
      // Anything carrying <meta name="robots" content="noindex"> MUST be
      // excluded here too. Submitting a noindexed URL in a sitemap is a
      // straight contradiction: Search Console reports every one as
      // "Submitted URL marked noindex", and a sitemap full of errors is
      // a sitemap Google learns to trust less. Six were being submitted
      // that way. If you add a noindex to a page, add it to this list.
      filter: (page) =>
        !page.includes('/account') &&
        !page.includes('/directory') &&
        !page.includes('/board') &&
        !page.includes('/coffee-hour') &&
        !page.includes('/admin') &&
        !page.includes('/login') &&
        !page.includes('/reset-password') &&
        !page.includes('/welcome') &&
        !page.includes('/preview') &&
        // Placeholders until Fr. Antonios's guides are posted; put them back then.
        !page.includes('/orthodox-vs-catholic') &&
        !page.includes('/orthodox-vs-protestant') &&
        // noindex, and an account-holders' form besides.
        !page.includes('/table/share') &&
        // Templates that need a ?slug= to show anything. Without one
        // they render "no recipe was named", which is a thin page in
        // Google's eyes and a dead end in a visitor's. The real pages
        // they build are not static URLs, so there is nothing here for
        // a sitemap to point at.
        !page.includes('/table/recipe') &&
        !page.includes('/newsletter/issue') &&
        !page.includes('/learn/library/reader') &&
        // Shows the sign-in page to visitors and is noindex, so it stays
        // out of the sitemap (a noindexed URL there is a Search Console error).
        !page.includes('/learn/catechumen') &&
        // A meta-refresh redirect to /login/?register=1 — a short thing
        // to say out loud, not a page to index.
        !page.includes('/register'),
    }),
  ],
  vite: {
    plugins: [tailwindcss()]
  }
});