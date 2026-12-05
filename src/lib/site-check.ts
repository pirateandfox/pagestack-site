// The free WordPress site check behind /wordpress: is it WordPress, how big is it, does it use
// anything PageStack doesn't replace (a shop, memberships, bookings…), and what would moving it
// cost. No AI: it reads what every WordPress site publishes.
//
//   1. /wp-json/ lists the site's API namespaces. Plugins that add features register one, so a
//      shop (wc/), memberships, courses and bookings show up there.
//   2. /wp-json/wp/v2/pages and /posts report their totals in the X-WP-Total header.
//   3. When the API is switched off: the sitemaps (WordPress core, Yoast, Rank Math), and the home
//      page's HTML for signs of WordPress and of the plugins above.
//   4. /wp-json/wp/v2/comments: how many approved comments, and when the newest was left. They all
//      move with the site and comments stay open (PageStack Comments). `active` (one in the last
//      year) only goes in our own notes and tags.
//
// fetch is passed in, so tests can answer for a pretend site. Nothing here touches Stack or email;
// see site-check-server.ts.

export const PRICES = {
  tiers: [
    { id: 'tier-50', pages: 50, price: 300, checkout: 'https://api.stackapp.co/payment-link/6b11b386906a8b62055dc3c6' },
    { id: 'tier-500', pages: 500, price: 500, checkout: 'https://api.stackapp.co/payment-link/6b11b43721a48a3872d2bc80' },
    { id: 'tier-1000', pages: 1000, price: 750, checkout: 'https://api.stackapp.co/payment-link/6b11b44f906a8b62055dc3cd' },
  ],
  /** Posts are cheap to import: each tier includes this many posts per page of its limit. */
  postsPerPage: 10,
} as const;

/**
 * The two monthly plans. With either one, the move itself is free. The tier price above is for a
 * move on its own: the site is then theirs, on their own free GitHub and Cloudflare accounts.
 * `checkout` is a Stack payment link per billing period (an empty one asks people to email
 * instead, see planHref).
 */
export const PLANS = {
  hosted: {
    name: 'We look after everything',
    monthly: 39, yearly: 390,
    checkout: { monthly: 'https://api.stackapp.co/payment-link/6b14912e4f5353fbf32c9c75', yearly: 'https://api.stackapp.co/payment-link/6b14915af1ebd38419e7a971' },
  },
  self: {
    name: 'On your own accounts',
    monthly: 29, yearly: 290,
    checkout: { monthly: 'https://api.stackapp.co/payment-link/6b14917df1ebd38419e7a972', yearly: 'https://api.stackapp.co/payment-link/6b1491a0f1ebd38419e7a973' },
  },
} as const;
export type PlanId = keyof typeof PLANS;
export const SALES_EMAIL = 'support@pagestack.dev';

/** Where a plan's button goes: its payment page, or an email to us saying which plan and site. */
export function planHref(plan: PlanId, period: 'monthly' | 'yearly', host: string, email?: string): string {
  const link = PLANS[plan].checkout[period];
  if (link) {
    const u = new URL(link);
    if (email) u.searchParams.set('email', email);
    return u.href;
  }
  const subject = `Move ${host}: ${PLANS[plan].name}, ${period}`;
  return `mailto:${SALES_EMAIL}?subject=${encodeURIComponent(subject)}`;
}

/**
 * The payment page for a tier (a Stack payment link, so the order lands on the contact and starts
 * the "Paid" workflow), with the person's email filled in so the payment joins their existing
 * contact and deal. Null for quotes.
 */
export function checkoutFor(tier: string | null, email?: string): string | null {
  const t = PRICES.tiers.find((x) => x.id === tier);
  if (!t) return null;
  const u = new URL(t.checkout);
  if (email) u.searchParams.set('email', email);
  return u.href;
}

/** A comment newer than this means the blog is still in use (our notes and the Stack tag). */
export const ACTIVE_COMMENT_DAYS = 365;

export type Verdict = 'fit' | 'not-a-fit' | 'quote' | 'not-wordpress' | 'unreachable';

export interface CheckResult {
  url: string;
  verdict: Verdict;
  wordpress: boolean;
  pages: number | null;
  posts: number | null;
  /** How the counts were found. */
  countedFrom: 'api' | 'sitemap' | 'none';
  /** Features PageStack doesn't replace, in plain words ("an online shop (WooCommerce)"). */
  blockers: string[];
  /** Plugins noticed that we handle (forms, SEO…), for our notes. */
  plugins: string[];
  tier: (typeof PRICES.tiers)[number]['id'] | 'tier-quote' | null;
  price: number | null;
  /** Approved comments (null when the API is off). `active`: one left in the last ACTIVE_COMMENT_DAYS. */
  comments: { total: number; latest: string | null; active: boolean } | null;
  /** Plain-language notes for the person, e.g. that we couldn't count posts. */
  notes: string[];
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** Namespace prefix (from /wp-json/) or HTML hint → what it means. Blockers first. */
const BLOCKERS: [RegExp, string][] = [
  [/^wc\/|^wc-|woocommerce/, 'an online shop (WooCommerce)'],
  [/^edd\/|easy-digital-downloads/, 'digital downloads for sale (Easy Digital Downloads)'],
  [/^memberpress|^mp\//, 'memberships (MemberPress)'],
  [/^pmpro|paid-memberships-pro/, 'memberships (Paid Memberships Pro)'],
  [/^rcp\/|restrict-content-pro/, 'memberships (Restrict Content Pro)'],
  [/^wc-memberships|^wcm\//, 'memberships (WooCommerce Memberships)'],
  [/^learndash|^ldlms\//, 'online courses (LearnDash)'],
  [/^lifterlms|^llms\//, 'online courses (LifterLMS)'],
  [/^tutor\/|tutor-lms/, 'online courses (Tutor LMS)'],
  [/^bookly/, 'online booking (Bookly)'],
  [/^wc-bookings/, 'online booking (WooCommerce Bookings)'],
  [/^amelia|^wpamelia/, 'online booking (Amelia)'],
  [/^buddypress|^buddyboss/, 'a member community (BuddyPress)'],
  [/^bbp\/|bbpress/, 'a forum (bbPress)'],
  [/^tribe\/tickets|event-tickets/, 'ticket sales (Event Tickets)'],
  [/^give-api|^give\//, 'online donations with donor accounts (GiveWP)'],
  [/^ultimate-member|^um\//, 'user accounts and logins (Ultimate Member)'],
];
const HANDLED: [RegExp, string][] = [
  [/^contact-form-7/, 'Contact Form 7'],
  [/^gf\/|gravityforms/, 'Gravity Forms'],
  [/^wpforms/, 'WPForms'],
  [/^yoast/, 'Yoast SEO'],
  [/^rankmath/, 'Rank Math'],
  [/^elementor/, 'Elementor'],
  [/^jetpack/, 'Jetpack'],
  [/^tribe\/events/, 'The Events Calendar'],
];

/** "Example.com/blog" → "https://example.com". Refuses anything that isn't a public web address. */
export function normalizeUrl(input: string): string | null {
  let s = String(input ?? '').trim();
  if (!s || s.length > 300) return null;
  if (!/^[a-z]+:\/\//i.test(s)) s = `https://${s}`;
  let u: URL;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase();
  if (!host.includes('.') || host.endsWith('.local') || host.endsWith('.internal') || host === 'localhost') return null;
  if (/^[\d.]+$/.test(host) || host.includes(':')) return null; // IP addresses
  if (u.username || u.password) return null;
  return `${u.protocol}//${host}${u.port ? `:${u.port}` : ''}`;
}

/** Which tier a site falls in. Posts beyond a tier's allowance move it up a tier. */
export function priceFor(pages: number, posts: number): { tier: CheckResult['tier']; price: number | null } {
  for (const t of PRICES.tiers) {
    if (pages <= t.pages && posts <= t.pages * PRICES.postsPerPage) return { tier: t.id, price: t.price };
  }
  return { tier: 'tier-quote', price: null };
}

export function classify(names: string[]): { blockers: string[]; plugins: string[] } {
  const blockers = new Set<string>(), plugins = new Set<string>();
  for (const n of names.map((x) => x.toLowerCase())) {
    for (const [re, label] of BLOCKERS) if (re.test(n)) blockers.add(label);
    for (const [re, label] of HANDLED) if (re.test(n)) plugins.add(label);
  }
  return { blockers: [...blockers], plugins: [...plugins] };
}

/** Plugin folders named in the HTML (/wp-content/plugins/<name>/), as hints when the API is off. */
export function pluginsInHtml(html: string): string[] {
  return [...new Set([...html.matchAll(/\/wp-content\/plugins\/([a-z0-9_-]+)\//gi)].map((m) => m[1].toLowerCase()))];
}

const looksLikeWordPress = (html: string) => /\/wp-content\/|\/wp-includes\/|<meta[^>]+generator[^>]+WordPress/i.test(html);

/** The URLs listed in a sitemap or sitemap index. */
export function sitemapLocs(xml: string): string[] {
  return [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1].replace(/&amp;/g, '&'));
}

export async function checkSite(input: string, fetchFn: Fetch = fetch, now = Date.now()): Promise<CheckResult> {
  const url = normalizeUrl(input);
  const base: CheckResult = { url: url ?? String(input).slice(0, 300), verdict: 'unreachable', wordpress: false, pages: null, posts: null, countedFrom: 'none', blockers: [], plugins: [], tier: null, price: null, comments: null, notes: [] };
  if (!url) return { ...base, notes: ['That doesn\'t look like a website address.'] };

  const get = async (path: string, ms = 8000) => {
    try {
      const res = await fetchFn(url + path, { redirect: 'follow', headers: { Accept: '*/*', 'User-Agent': 'PageStack site check (+https://pagestack.dev/wordpress)' }, signal: AbortSignal.timeout(ms) });
      return res;
    } catch { return null; }
  };
  const text = async (res: Response | null, max = 2_000_000) => {
    if (!res || !res.ok) return '';
    const t = await res.text();
    return t.slice(0, max);
  };

  // The home page: reachable at all, and any WordPress traces.
  const homeRes = await get('/');
  if (!homeRes) return { ...base, notes: ['We couldn\'t reach the site. Check the address, or try again in a minute.'] };
  const home = await text(homeRes);

  // 1. The REST API.
  let namespaces: string[] = [];
  const apiRes = await get('/wp-json/');
  if (apiRes?.ok && (apiRes.headers.get('content-type') ?? '').includes('json')) {
    try { namespaces = ((await apiRes.json()) as { namespaces?: string[] }).namespaces ?? []; } catch { /* not the API */ }
  }
  const wordpress = namespaces.includes('wp/v2') || looksLikeWordPress(home);
  if (!wordpress) return { ...base, verdict: 'not-wordpress', notes: ['This doesn\'t look like a WordPress site. We can still quote it by hand.'] };

  const { blockers, plugins } = classify([...namespaces, ...pluginsInHtml(home)]);
  const result: CheckResult = { ...base, wordpress: true, blockers, plugins };

  // 2. Counts from the API.
  const total = async (type: 'pages' | 'posts') => {
    const res = await get(`/wp-json/wp/v2/${type}?per_page=1&_fields=id`);
    const n = Number(res?.ok ? res.headers.get('x-wp-total') : NaN);
    return Number.isFinite(n) ? n : null;
  };
  if (namespaces.includes('wp/v2')) {
    [result.pages, result.posts, result.comments] = await Promise.all([total('pages'), total('posts'), comments(get, now)]);
    if (result.pages !== null || result.posts !== null) result.countedFrom = 'api';
  }

  // 3. Counts from the sitemaps.
  if (result.pages === null || result.posts === null) {
    const counted = await countFromSitemaps(get, text);
    if (counted) {
      result.pages ??= counted.pages;
      result.posts ??= counted.posts;
      result.countedFrom = result.countedFrom === 'api' ? 'api' : 'sitemap';
    }
  }

  if (result.pages === null && result.posts === null) {
    result.verdict = 'quote';
    result.tier = 'tier-quote';
    result.notes.push('Your site hides its page count, so we\'ll quote it by hand. It usually takes us a day.');
    return result;
  }
  if (result.countedFrom === 'sitemap') result.notes.push('Counted from your sitemap, so the numbers may be a little off. The price won\'t change unless they\'re very different.');

  if (blockers.length) { result.verdict = 'not-a-fit'; return result; }
  const c = result.comments;
  if (c && c.total > 0) result.notes.push(`Your ${c.total.toLocaleString('en-US')} comment${c.total === 1 ? '' : 's'} come${c.total === 1 ? 's' : ''} with you, with replies and avatars, and people can keep commenting: new comments wait for your approval, as they do in WordPress.`);
  const { tier, price } = priceFor(result.pages ?? 0, result.posts ?? 0);
  Object.assign(result, { tier, price, verdict: price === null ? 'quote' : 'fit' });
  return result;
}

/** Approved comments: the total, and the date of the newest (the API lists newest first). */
async function comments(get: (p: string) => Promise<Response | null>, now: number): Promise<CheckResult['comments']> {
  const res = await get('/wp-json/wp/v2/comments?per_page=1&_fields=date_gmt');
  const total = Number(res?.ok ? res.headers.get('x-wp-total') : NaN);
  if (!res || !Number.isFinite(total)) return null;
  let latest: string | null = null;
  if (total > 0) {
    try { const d = ((await res.json()) as { date_gmt?: string }[])[0]?.date_gmt; if (d && !Number.isNaN(Date.parse(d + 'Z'))) latest = d.slice(0, 10); } catch { /* no body */ }
  }
  const active = latest !== null && now - Date.parse(latest + 'T00:00:00Z') < ACTIVE_COMMENT_DAYS * 86_400_000;
  return { total, latest, active };
}

/**
 * What a child sitemap lists, from its file name. WordPress core: wp-sitemap-posts-<type>-1.xml
 * (so pages are wp-sitemap-posts-page-1.xml). Yoast and Rank Math: <type>-sitemap.xml,
 * page-sitemap2.xml. Categories, tags, authors and other post types aren't counted.
 */
export function sitemapKind(loc: string): 'pages' | 'posts' | null {
  const file = loc.split('?')[0].split('/').pop() ?? '';
  const type = file.match(/^wp-sitemap-posts-([a-z0-9_-]+?)-\d+\.xml$/i)?.[1] ?? file.match(/^([a-z0-9_]+)-sitemap\d*\.xml$/i)?.[1];
  return type === 'page' ? 'pages' : type === 'post' ? 'posts' : null;
}

/** Pages and posts from wp-sitemap.xml, Yoast or Rank Math. Reads at most 20 child sitemaps. */
async function countFromSitemaps(get: (p: string) => Promise<Response | null>, text: (r: Response | null) => Promise<string>) {
  for (const index of ['/wp-sitemap.xml', '/sitemap_index.xml', '/sitemap.xml']) {
    const xml = await text(await get(index));
    if (!xml.includes('<loc>')) continue;
    const children = sitemapLocs(xml).filter((l) => /sitemap/i.test(l) && /\.xml/i.test(l)).slice(0, 20);
    if (!children.length) continue;
    let pages = 0, posts = 0, any = false;
    for (const loc of children) {
      const kind = sitemapKind(loc);
      if (!kind) continue;
      let path: string;
      try { path = new URL(loc).pathname + new URL(loc).search; } catch { continue; }
      const n = sitemapLocs(await text(await get(path))).length;
      any = true;
      if (kind === 'pages') pages += n; else posts += n;
    }
    if (any) return { pages, posts };
  }
  return null;
}
