import test from 'node:test';
import assert from 'node:assert/strict';
import { checkSite, checkoutFor, normalizeUrl, priceFor, sitemapKind, classify, pluginsInHtml, planHref, PLANS, SALES_EMAIL } from '../src/lib/site-check.ts';

/** A pretend site: path → [status, body, headers]. Anything else is a 404. */
function site(routes: Record<string, [number, string, Record<string, string>?]>) {
  const seen: string[] = [];
  const fetchFn = async (url: string) => {
    const u = new URL(url);
    const key = u.pathname + u.search;
    seen.push(key);
    const r = routes[key] ?? routes[u.pathname];
    if (!r) return new Response('not found', { status: 404 });
    return new Response(r[1], { status: r[0], headers: r[2] ?? {} });
  };
  return { fetchFn, seen };
}
const json = { 'content-type': 'application/json; charset=UTF-8' };
const api = (namespaces: string[]) => [200, JSON.stringify({ name: 'A site', namespaces }), json] as [number, string, Record<string, string>];
const total = (n: number) => [200, '[]', { 'x-wp-total': String(n), ...json }] as [number, string, Record<string, string>];
const wpHome: [number, string] = [200, '<html><link rel="stylesheet" href="/wp-content/themes/x/style.css"></html>'];

test('addresses: bare domains get https, paths go, private and odd ones are refused', () => {
  assert.equal(normalizeUrl('Example.com/blog?x=1'), 'https://example.com');
  assert.equal(normalizeUrl('http://www.example.org'), 'http://www.example.org');
  for (const bad of ['', 'localhost', 'http://127.0.0.1', 'https://10.0.0.1/', 'ftp://example.com', 'https://user:pw@example.com', 'printer.local', 'example']) assert.equal(normalizeUrl(bad), null, bad);
});

test('prices: tiers by pages, and posts beyond 10 per page of the limit move it up', () => {
  assert.deepEqual(priceFor(12, 40), { tier: 'tier-50', price: 300 });
  assert.deepEqual(priceFor(50, 500), { tier: 'tier-50', price: 300 });
  assert.deepEqual(priceFor(20, 501), { tier: 'tier-500', price: 500 });
  assert.deepEqual(priceFor(800, 100), { tier: 'tier-1000', price: 750 });
  assert.deepEqual(priceFor(1001, 0), { tier: 'tier-quote', price: null });
  assert.deepEqual(priceFor(10, 20000), { tier: 'tier-quote', price: null });
});

test('checkout: each price has its own payment page, with the email filled in; quotes have none', () => {
  const links = ['tier-50', 'tier-500', 'tier-1000'].map((t) => checkoutFor(t, 'ada+test@example.com'));
  assert.equal(new Set(links).size, 3);
  for (const l of links) {
    const u = new URL(l!);
    assert.match(u.href, /^https:\/\/api\.stackapp\.co\/payment-link\/[0-9a-f]{24}\?/);
    assert.equal(u.searchParams.get('email'), 'ada+test@example.com');
  }
  assert.equal(checkoutFor('tier-quote', 'a@b.co'), null);
  assert.equal(checkoutFor(null), null);
});

test('sitemap file names: core, Yoast and Rank Math', () => {
  assert.equal(sitemapKind('https://a.com/wp-sitemap-posts-page-1.xml'), 'pages');
  assert.equal(sitemapKind('https://a.com/wp-sitemap-posts-post-3.xml'), 'posts');
  assert.equal(sitemapKind('https://a.com/wp-sitemap-taxonomies-category-1.xml'), null);
  assert.equal(sitemapKind('https://a.com/wp-sitemap-posts-product-1.xml'), null);
  assert.equal(sitemapKind('https://a.com/page-sitemap.xml'), 'pages');
  assert.equal(sitemapKind('https://a.com/post-sitemap2.xml'), 'posts');
  assert.equal(sitemapKind('https://a.com/category-sitemap.xml'), null);
});

test('plugins: shops and memberships block, forms and SEO are fine', () => {
  const r = classify(['wp/v2', 'wc/v3', 'contact-form-7/v1', 'yoast/v1', 'memberpress/v1']);
  assert.deepEqual(r.blockers.sort(), ['an online shop (WooCommerce)', 'memberships (MemberPress)']);
  assert.deepEqual(r.plugins.sort(), ['Contact Form 7', 'Yoast SEO']);
  assert.deepEqual(pluginsInHtml('<script src="/wp-content/plugins/woocommerce/a.js"></script><link href="/wp-content/plugins/WPForms/x.css">'), ['woocommerce', 'wpforms']);
});

test('a small brochure site with the API on: counted, priced, fits', async () => {
  const { fetchFn } = site({ '/': wpHome, '/wp-json/': api(['oembed/1.0', 'wp/v2', 'contact-form-7/v1']), '/wp-json/wp/v2/pages': total(14), '/wp-json/wp/v2/posts': total(62) });
  const r = await checkSite('smallsite.com', fetchFn);
  assert.equal(r.verdict, 'fit');
  assert.equal(r.url, 'https://smallsite.com');
  assert.deepEqual([r.pages, r.posts, r.countedFrom, r.tier, r.price], [14, 62, 'api', 'tier-50', 300]);
  assert.deepEqual(r.plugins, ['Contact Form 7']);
});

test('a shop is not a fit, whatever its size', async () => {
  const { fetchFn } = site({ '/': wpHome, '/wp-json/': api(['wp/v2', 'wc/v3', 'wc/store']), '/wp-json/wp/v2/pages': total(8), '/wp-json/wp/v2/posts': total(3) });
  const r = await checkSite('https://shop.example', fetchFn);
  assert.equal(r.verdict, 'not-a-fit');
  assert.deepEqual(r.blockers, ['an online shop (WooCommerce)']);
  assert.equal(r.price, null);
});

test('API switched off: counted from the core sitemap, plugins read from the HTML', async () => {
  const urls = (n: number) => `<urlset>${Array.from({ length: n }, (_, i) => `<url><loc>https://a.com/${i}/</loc></url>`).join('')}</urlset>`;
  const { fetchFn } = site({
    '/': [200, '<html><script src="/wp-content/plugins/contact-form-7/x.js"></script></html>'],
    '/wp-json/': [403, 'forbidden'],
    '/wp-sitemap.xml': [200, '<sitemapindex><sitemap><loc>https://a.com/wp-sitemap-posts-post-1.xml</loc></sitemap><sitemap><loc>https://a.com/wp-sitemap-posts-page-1.xml</loc></sitemap><sitemap><loc>https://a.com/wp-sitemap-taxonomies-category-1.xml</loc></sitemap></sitemapindex>'],
    '/wp-sitemap-posts-post-1.xml': [200, urls(120)],
    '/wp-sitemap-posts-page-1.xml': [200, urls(9)],
    '/wp-sitemap-taxonomies-category-1.xml': [200, urls(30)],
  });
  const r = await checkSite('a.com', fetchFn);
  assert.deepEqual([r.verdict, r.pages, r.posts, r.countedFrom, r.price], ['fit', 9, 120, 'sitemap', 300]);
  assert.deepEqual(r.plugins, ['Contact Form 7']);
  assert.match(r.notes.join(' '), /sitemap/);
});

test('not WordPress, unreachable, and a hidden count each say so', async () => {
  const notWp = await checkSite('squarespace.example', site({ '/': [200, '<html>Squarespace</html>'] }).fetchFn);
  assert.equal(notWp.verdict, 'not-wordpress');
  const down = await checkSite('down.example', async () => { throw new Error('ECONNREFUSED'); });
  assert.equal(down.verdict, 'unreachable');
  const hidden = await checkSite('hidden.example', site({ '/': wpHome }).fetchFn);
  assert.deepEqual([hidden.verdict, hidden.tier], ['quote', 'tier-quote']);
  assert.equal((await checkSite('not a url', fetch)).verdict, 'unreachable');
});

test('comments: counted, always a fit, and they come with the site', async () => {
  const now = Date.parse('2026-12-02T12:00:00Z');
  const comments = (n: number, date?: string) => [200, JSON.stringify(date ? [{ date_gmt: date }] : []), { 'x-wp-total': String(n), ...json }] as [number, string, Record<string, string>];
  const blog = (c?: [number, string, Record<string, string>]) => site({ '/': wpHome, '/wp-json/': api(['wp/v2']), '/wp-json/wp/v2/pages': total(10), '/wp-json/wp/v2/posts': total(40), ...(c ? { '/wp-json/wp/v2/comments': c } : {}) }).fetchFn;

  const none = await checkSite('a.com', blog(comments(0)), now);
  assert.deepEqual([none.verdict, none.comments], ['fit', { total: 0, latest: null, active: false }]);
  assert.equal(none.notes.length, 0);

  const old = await checkSite('a.com', blog(comments(37, '2023-05-14T09:12:00')), now);
  assert.deepEqual([old.verdict, old.price, old.comments], ['fit', 300, { total: 37, latest: '2023-05-14', active: false }]);
  assert.match(old.notes[0], /37 comments come with you/);

  const active = await checkSite('a.com', blog(comments(212, '2026-11-20T18:00:00')), now);
  assert.deepEqual([active.verdict, active.price, active.comments?.active], ['fit', 300, true]);
  assert.match(active.notes[0], /212 comments come with you/);

  const closed = await checkSite('a.com', blog(), now); // comments endpoint off: unknown, not a blocker
  assert.deepEqual([closed.verdict, closed.comments], ['fit', null]);
});

test('plan links: each plan and period has its own payment page, with the email filled in', () => {
  const pages = new Set<string>();
  for (const plan of ['hosted', 'self'] as const) for (const period of ['monthly', 'yearly'] as const) {
    const href = new URL(planHref(plan, period, 'example.org', 'a@example.org'));
    assert.equal(href.origin, 'https://api.stackapp.co');
    assert.equal(href.searchParams.get('email'), 'a@example.org');
    pages.add(href.pathname);
  }
  assert.equal(pages.size, 4);
  assert.ok(SALES_EMAIL.includes('@'));
});

test('plans: a year costs ten months', () => {
  for (const p of Object.values(PLANS)) assert.equal(p.yearly, p.monthly * 10);
});
