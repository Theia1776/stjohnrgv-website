/**
 * The newcomer guides, in the order we want them read.
 *
 * One list, used by the Our Faith menu (Header.astro), the Start Here
 * list (learn/index.astro) and the Previous / Next links at the foot
 * of every guide (InfoPage.astro), so the order is changed in one place.
 */
export const guideOrder = [
  { href: "/glossary/", name: "A Short Glossary", menu: "A Short Glossary" },
  { href: "/orthodox-vs-catholic/", name: "Orthodox and Catholic", menu: "Orthodox & Catholic" },
  { href: "/orthodox-vs-protestant/", name: "Orthodox and Protestant", menu: "Orthodox & Protestant" },
  { href: "/becoming-orthodox/", name: "Becoming Orthodox", menu: "Becoming Orthodox" },
  { href: "/first-visit/", name: "Your First Visit", menu: "Your First Visit" },
  { href: "/divine-liturgy/", name: "The Divine Liturgy", menu: "The Divine Liturgy" },
  { href: "/communion/", name: "Holy Communion", menu: "Holy Communion" },
  { href: "/sacraments/", name: "The Sacraments", menu: "The Sacraments" },
  { href: "/pray-at-home/", name: "Praying at Home", menu: "Praying at Home" },
  { href: "/prayer-rope/", name: "The Prayer Rope", menu: "The Prayer Rope" },
] as const;

/** Previous and next guide for a page path, or nulls when it is not a guide. */
export function guideNeighbors(pathname: string) {
  const path = pathname.endsWith("/") ? pathname : pathname + "/";
  const i = guideOrder.findIndex((g) => g.href === path);
  if (i === -1) return { index: -1, prev: null, next: null };
  return {
    index: i,
    prev: i > 0 ? guideOrder[i - 1] : null,
    next: i < guideOrder.length - 1 ? guideOrder[i + 1] : null,
  };
}
