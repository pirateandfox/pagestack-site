// The site check block (src/sections/SiteCheck.astro): sends the form to /api/site-check and draws
// the result. Text from the server is only ever set as textContent; the editable messages are the
// site's own HTML, cleaned when saved.
interface Result {
  url: string; verdict: 'fit' | 'not-a-fit' | 'quote' | 'not-wordpress' | 'unreachable';
  pages: number | null; posts: number | null; blockers: string[]; price: number | null; tier: string | null; notes: string[];
}
import { tr } from '../lib/client-words.ts';
import { checkoutFor, planHref, PLANS } from '../lib/site-check.ts';

interface Texts { fit: string; notFit: string; quote: string; notWp: string; start: string; startHref: string; monthly: string }

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
const rich = (html: string) => { const d = el('div', 'rich'); d.innerHTML = html; return d; };
const n = (v: number | null) => (v === null ? '?' : v.toLocaleString(document.documentElement.lang));

/** The check's notes arrive in English. The one about comments has a number in it. */
const noteText = (note: string) => {
  const m = /^Your ([\d,]+) comments? comes? with you/.exec(note);
  return m ? tr(note.replace(m[1], '{n}'), { n: m[1] === '1' ? 1 : Number(m[1].replace(/,/g, '')).toLocaleString(document.documentElement.lang) }) : tr(note);
};

function draw(box: HTMLElement, r: Result, t: Texts, email: string) {
  box.replaceChildren();
  const host = (() => { try { return new URL(r.url).host; } catch { return r.url; } })();
  const card = el('div', `check__card check__card--${r.verdict}`);
  if (r.verdict === 'unreachable') {
    card.append(el('h3', '', tr('We couldn\'t check that site')), el('p', '', tr(r.notes[0] ?? 'Please check the address and try again.')));
    box.append(card);
    return;
  }
  if (r.verdict === 'not-wordpress') {
    card.append(el('h3', '', tr('{host} isn\'t on WordPress', { host })), rich(t.notWp));
    box.append(card);
    return;
  }
  const stats = el('dl', 'check__stats');
  for (const [k, v] of [[tr('Pages'), n(r.pages)], [tr('Blog posts'), n(r.posts)]] as const) {
    const d = el('div'); d.append(el('dt', '', k), el('dd', '', v)); stats.append(d);
  }
  if (r.verdict === 'fit') {
    card.append(el('p', 'eyebrow', tr('Good news')), el('h3', '', tr('We can move {host}.', { host })), stats, rich(t.fit), rich(t.monthly));
    // Three ways: we host it, their own accounts, or the move alone. Prices come from site-check.ts.
    const opts = el('ul', 'check__options');
    const option = (title: string, price: string, text: string, links: [string, string][], featured = false) => {
      const li = el('li', `check__option${featured ? ' check__option--featured' : ''}`);
      li.append(el('h4', '', title), el('p', 'check__price', price), el('p', '', text));
      const row = el('div', 'check__links');
      links.forEach(([label, href], i) => {
        const a = el('a', i === 0 && featured ? 'btn' : 'btn btn--outline', label) as HTMLAnchorElement;
        a.href = href;
        row.append(a);
      });
      li.append(row);
      opts.append(li);
    };
    option(tr(PLANS.hosted.name), tr('${price} a month · move free', { price: PLANS.hosted.monthly }),
      tr('We host it for you. Email us whatever you want changed and it\'s done. Nothing to set up or log in to.'),
      [[tr('${price} a month', { price: PLANS.hosted.monthly }), planHref('hosted', 'monthly', host, email)], [tr('${price} a year', { price: PLANS.hosted.yearly }), planHref('hosted', 'yearly', host, email)]], true);
    option(tr(PLANS.self.name), tr('${price} a month · move free', { price: PLANS.self.monthly }),
      tr('The site lives in your own free GitHub and Cloudflare accounts (two sign-ups, about ten minutes, and we walk you through them). You still email us for changes.'),
      [[tr('${price} a month', { price: PLANS.self.monthly }), planHref('self', 'monthly', host, email)], [tr('${price} a year', { price: PLANS.self.yearly }), planHref('self', 'yearly', host, email)]]);
    let moveHref = checkoutFor(r.tier, email);
    if (!moveHref && t.startHref) {
      const u = new URL(t.startHref, location.href);
      u.searchParams.set('site', host);
      moveHref = u.href;
    }
    option(tr('Just the move'), tr('${price} once', { price: r.price ?? '' }),
      tr('We move it to your own free GitHub and Cloudflare accounts and hand it over. Then it\'s yours to run and edit, with nothing more to pay.'),
      moveHref ? [[t.start || tr('Book the move'), moveHref]] : []);
    card.append(opts);
    const foot = el('div', 'check__foot');
    foot.append(el('p', 'muted', tr('We\'ve emailed you these results and options too. Not sure which? Reply to that email.')));
    card.append(foot);
  } else if (r.verdict === 'not-a-fit') {
    card.append(el('h3', '', tr('{host} needs more than a website move.', { host })), stats);
    const ul = el('ul', 'check__why');
    for (const b of r.blockers) ul.append(el('li', '', tr('It has {feature}.', { feature: tr(b) })));
    card.append(ul, rich(t.notFit));
  } else {
    card.append(el('h3', '', tr('We\'ll quote {host} by hand.', { host })), stats, rich(t.quote));
  }
  for (const note of r.notes) card.append(el('p', 'check__note muted', noteText(note)));
  box.append(card);
}

for (const form of document.querySelectorAll<HTMLFormElement>('form[data-site-check]')) {
  const sec = form.closest('section') ?? form.parentElement!;
  const box = sec.querySelector<HTMLElement>('.check__result')!;
  const texts: Texts = JSON.parse(sec.querySelector('[data-check-texts]')?.textContent || '{}');
  const status = form.querySelector<HTMLElement>('.form__status')!;
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    const data = Object.fromEntries(new FormData(form).entries()) as Record<string, string>;
    button.disabled = true;
    status.textContent = tr('Checking your site… this takes a few seconds.');
    try {
      const res = await fetch('/api/site-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ url: data.url, name: data.name, email: data.email, website_url: data.website_url, token: data['cf-turnstile-response'] ?? '', page: location.href }),
      });
      const out = await res.json().catch(() => ({ ok: false, error: 'Something went wrong. Please try again.' }));
      if (!out.ok) throw new Error(tr(out.error));
      status.textContent = '';
      if (out.result) { draw(box, out.result, texts, data.email); box.hidden = false; box.focus(); }
    } catch (err) {
      status.textContent = (err as Error).message || tr('Something went wrong. Please try again.');
      (window as any).turnstile?.reset?.();
    } finally {
      button.disabled = false;
    }
  });
}
