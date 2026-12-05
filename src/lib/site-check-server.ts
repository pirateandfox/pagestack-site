// POST /api/site-check (functions/api/site-check.ts): runs the check in site-check.ts, answers the
// page straight away, then records the lead in the background:
//   - in Stack (the PageStack sub-account): contact with fields and tags, and an opportunity in
//     the "PageStack Migrations" pipeline, at Checked, or at "Not a fit (Nestled.js)";
//   - by email to FORM_TO, so a lead is never lost if Stack is down or not set up;
//   - by email to the person: their results, with replies going to FORM_TO (until Stack's own
//     follow-up emails take over, this is the whole follow-up);
//   - the PageSpeed score of the old site, when PAGESPEED_API_KEY is set (it takes 10–30 s, so it
//     isn't on the page; it's written to the contact afterwards).
//
// Settings (Pages → Settings → Variables and Secrets):
//   STACK_API_KEY         a Private Integration token of the PageStack sub-account only, with
//                         contacts.write and opportunities.write
//   PAGESPEED_API_KEY     optional, Google PageSpeed Insights
//   TURNSTILE_SECRET, RESEND_API_KEY, FORM_TO, FORM_FROM   as for forms (form-server.ts)
import { checkSite, checkoutFor, normalizeUrl, planHref, PLANS, PRICES, type CheckResult } from './site-check.ts';
import { STACK } from './stack-ids.ts';
import { stack } from './stack-api.ts';
import { turnstileOk } from './form-server.ts';

export interface SiteCheckEnv {
  STACK_API_KEY?: string;
  PAGESPEED_API_KEY?: string;
  TURNSTILE_SECRET?: string;
  RESEND_API_KEY?: string;
  FORM_TO?: string;
  FORM_FROM?: string;
}

const EMAIL = /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[a-z]{2,}$/i;
const CACHE_SECONDS = 24 * 3600;

export async function handleSiteCheck(request: Request, env: SiteCheckEnv, waitUntil: (p: Promise<unknown>) => void): Promise<Response> {
  const fail = (error: string, status = 400) => Response.json({ ok: false, error }, { status });
  const origin = request.headers.get('origin');
  if (origin && new URL(origin).host !== new URL(request.url).host) return fail('Forbidden.', 403);

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return fail('Please fill in the form and try again.'); }
  const str = (k: string, max = 300) => String(body[k] ?? '').trim().slice(0, max);
  const name = str('name', 120), email = str('email', 200), site = str('url');
  if (str('website_url')) return Response.json({ ok: true, result: null }); // honeypot
  if (!normalizeUrl(site)) return fail('Please enter your website\'s address, like yoursite.com.');
  if (!EMAIL.test(email)) return fail('Please enter your email address, so we can send you the results.');

  if (env.TURNSTILE_SECRET) {
    const token = str('token', 4096);
    if (!token || !(await turnstileOk(env.TURNSTILE_SECRET, token, request.headers.get('cf-connecting-ip')))) return fail('The spam check did not pass. Please try again.');
  }

  const result = await cachedCheck(site);
  waitUntil(recordLead(env, { name, email, result, utm: utmFrom(str('page', 500)) }).catch((e) => console.error('[site-check] recording the lead failed', e)));
  return Response.json({ ok: true, result });
}

/** The same site checked twice in a day gets the first answer. */
async function cachedCheck(site: string): Promise<CheckResult> {
  const url = normalizeUrl(site)!;
  const cache = (globalThis as any).caches?.default as Cache | undefined;
  const key = new Request(`https://site-check.cache/${encodeURIComponent(url)}`);
  const hit = await cache?.match(key);
  if (hit) return hit.json();
  const result = await checkSite(url);
  if (result.verdict !== 'unreachable') await cache?.put(key, new Response(JSON.stringify(result), { headers: { 'Cache-Control': `max-age=${CACHE_SECONDS}`, 'Content-Type': 'application/json' } }));
  return result;
}

function utmFrom(page: string) {
  try {
    const q = new URL(page).searchParams;
    return Object.fromEntries(['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'gclid', 'fbclid'].filter((k) => q.get(k)).map((k) => [k, q.get(k)!.slice(0, 100)]));
  } catch { return {}; }
}

interface Lead { name: string; email: string; result: CheckResult; utm: Record<string, string> }

async function recordLead(env: SiteCheckEnv, lead: Lead) {
  const jobs: Promise<unknown>[] = [];
  let contactId: string | null = null;
  if (env.STACK_API_KEY) {
    contactId = await toStack(env.STACK_API_KEY, lead).catch((e) => { console.error('[site-check] Stack', e); return null; });
  }
  if (env.RESEND_API_KEY && env.FORM_TO && env.FORM_FROM) jobs.push(emailUs(env, lead, contactId));
  if (env.RESEND_API_KEY && env.FORM_TO && env.FORM_FROM && lead.result.verdict !== 'unreachable') jobs.push(emailLead(env, lead));
  if (env.PAGESPEED_API_KEY && contactId && env.STACK_API_KEY) jobs.push(speedBefore(env.PAGESPEED_API_KEY, env.STACK_API_KEY, contactId, lead.result.url));
  await Promise.allSettled(jobs);
}

/** Contact (upserted by email), tags added, opportunity upserted. Returns the contact id. */
async function toStack(token: string, { name, email, result, utm }: Lead): Promise<string> {
  const r = result;
  const [firstName, ...rest] = name.split(/\s+/);
  const f = STACK.fields;
  const customFields = [
    { id: f.siteUrl, field_value: r.url },
    r.pages !== null && { id: f.pages, field_value: r.pages },
    r.posts !== null && { id: f.posts, field_value: r.posts },
    { id: f.pluginsFound, field_value: [...r.blockers.map((b) => `NOT A FIT: ${b}`), ...r.plugins].join('\n') || '(none found)' },
    r.price !== null && { id: f.quote, field_value: r.price },
  ].filter(Boolean);
  const up = await stack(token, 'POST', '/contacts/upsert', {
    locationId: STACK.locationId, email, firstName: firstName || undefined, lastName: rest.join(' ') || undefined,
    website: r.url, source: utm.utm_source ? `site check (${utm.utm_source})` : 'pagestack.dev site check', customFields,
  });
  const contactId: string = up.contact?.id;
  if (!contactId) throw new Error('upsert returned no contact id');

  const tags = ['pagestack-lead', 'pagestack-source-site-check'];
  if (r.verdict === 'fit') tags.push('pagestack-fit');
  if (r.verdict === 'not-a-fit') tags.push('pagestack-not-a-fit');
  if (r.tier) tags.push(`pagestack-${r.tier}`);
  if (r.comments?.active) tags.push('pagestack-comments-active');
  await stack(token, 'POST', `/contacts/${contactId}/tags`, { tags });

  const stage = r.verdict === 'not-a-fit' ? STACK.stages.notAFit : STACK.stages.checked;
  const host = new URL(r.url).host;
  await stack(token, 'POST', '/opportunities/upsert', {
    locationId: STACK.locationId, pipelineId: STACK.pipelineId, pipelineStageId: stage, contactId,
    name: `${host} migration`, status: 'open', ...(r.price !== null ? { monetaryValue: PLANS.hosted.yearly } : {}),
  });
  if (Object.keys(utm).length) {
    await stack(token, 'POST', `/contacts/${contactId}/notes`, { body: `Site check came from: ${Object.entries(utm).map(([k, v]) => `${k}=${v}`).join(', ')}` });
  }
  return contactId;
}

async function speedBefore(psiKey: string, token: string, contactId: string, url: string) {
  const q = new URLSearchParams({ url, strategy: 'mobile', category: 'performance', key: psiKey });
  const res = await fetch(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${q}`, { signal: AbortSignal.timeout(25_000) });
  if (!res.ok) return;
  const score = (await res.json() as any)?.lighthouseResult?.categories?.performance?.score;
  if (typeof score !== 'number') return;
  await stack(token, 'PUT', `/contacts/${contactId}`, { customFields: [{ id: STACK.fields.speedBefore, field_value: Math.round(score * 100) }] });
}

async function emailUs(env: SiteCheckEnv, { name, email, result: r, utm }: Lead, contactId: string | null) {
  const verdict = { fit: `Fits: ${r.tier}, $${r.price}`, 'not-a-fit': 'Not a fit (Nestled.js)', quote: 'Needs a quote', 'not-wordpress': 'Not WordPress', unreachable: 'Unreachable' }[r.verdict];
  const lines = [
    `${name || '(no name)'} <${email}> checked ${r.url}`,
    `Result: ${verdict}`,
    `Pages: ${r.pages ?? '?'} · Posts: ${r.posts ?? '?'} (from ${r.countedFrom})`,
    r.blockers.length ? `Not a fit because: ${r.blockers.join(', ')}` : '',
    r.plugins.length ? `Plugins seen: ${r.plugins.join(', ')}` : '',
    r.comments ? `Comments: ${r.comments.total}${r.comments.latest ? `, newest ${r.comments.latest}` : ''}${r.comments.active ? ' (still active)' : ''}` : 'Comments: unknown (API off)',
    Object.keys(utm).length ? `Came from: ${Object.entries(utm).map(([k, v]) => `${k}=${v}`).join(', ')}` : '',
    contactId ? `Stack contact: https://app.gohighlevel.com/v2/location/${STACK.locationId}/contacts/detail/${contactId}` : 'Not in Stack (STACK_API_KEY not set, or Stack refused it: see the function logs).',
  ].filter(Boolean);
  await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.FORM_FROM, to: env.FORM_TO!.split(',').map((s) => s.trim()), reply_to: email, subject: `Site check: ${new URL(r.url).host}: ${verdict}`, text: lines.join('\n') }),
    signal: AbortSignal.timeout(10_000),
  });
}

/** The person's own copy of the result. Plain text, so it reads like a note from a person. */
async function emailLead(env: SiteCheckEnv, { name, email, result: r }: Lead) {
  const host = new URL(r.url).host;
  const hi = name ? `Hi ${name.split(/\s+/)[0]},` : 'Hi,';
  const counts = `We found ${r.pages ?? 'an unknown number of'} pages and ${r.posts ?? 'an unknown number of'} blog posts on ${host}.`;
  const body: Partial<Record<CheckResult['verdict'], { subject: string; text: string[] }>> = {
    fit: {
      subject: `${host}: we can move it`,
      text: [hi, counts,
        "We can move it to PageStack: every page and post, your images, your forms, and redirects from your old addresses so links people have shared keep working. You see and approve a preview before anything changes, and your email isn't touched.",
        'There are three ways to do it:',
        [`1. We look after everything: $${PLANS.hosted.monthly} a month, or $${PLANS.hosted.yearly} a year. The move is free. We host the site for you, and when you want something changed, you email us and it's done, as often as you like. Nothing to set up, nothing to log in to.`,
          `   Monthly: ${planHref('hosted', 'monthly', host, email)}`,
          `   Yearly: ${planHref('hosted', 'yearly', host, email)}`].join('\n'),
        [`2. On your own accounts: $${PLANS.self.monthly} a month, or $${PLANS.self.yearly} a year. The move is free, and you still email us for changes. The site lives in your own free GitHub and Cloudflare accounts: two sign-ups, about ten minutes, and we walk you through them.`,
          `   Monthly: ${planHref('self', 'monthly', host, email)}`,
          `   Yearly: ${planHref('self', 'yearly', host, email)}`].join('\n'),
        [`3. Just the move: $${r.price}, once. We move it to your own free GitHub and Cloudflare accounts and hand it over. After that it's yours to run and edit yourself, with nothing more to pay us.`,
          checkoutFor(r.tier, email) ? `   Book it: ${checkoutFor(r.tier, email)}` : '   Reply to this email to book it.'].join('\n'),
        "Not sure? Reply to this email and ask. A person reads it."],
    },
    'not-a-fit': {
      subject: `${host}: it needs a custom build`,
      text: [hi, counts,
        `${host} has ${r.blockers.join(', ')}, which a straight move to PageStack wouldn't keep working.`,
        "That calls for a custom build rather than a move. PageStack is made by Pirate & Fox, a web agency, and they build sites like yours on Nestled.js, a framework made for sites that do more than show pages. We've passed your details to them, and they'll be in touch within a working day to understand what you need and send you a custom quote. If you'd rather not, just reply and say so."],
    },
    quote: {
      subject: `${host}: we'll quote it by hand`,
      text: [hi, r.pages === null ? `We couldn't count the pages on ${host} automatically.` : counts,
        "We'll look at it ourselves and email you a fixed price within one working day. If there's anything we should know, reply to this email."],
    },
    'not-wordpress': {
      subject: `${host}: we'll quote it by hand`,
      text: [hi, `${host} doesn't look like a WordPress site, so our automatic check can't size it. We can still move it.`,
        "Reply to this email with a line or two about the site (roughly how many pages, and anything it does beyond showing pages), and we'll send you a fixed price."],
    },
  };
  const m = body[r.verdict];
  if (!m) return;
  // Comment notes matter to the person (what happens to their comments); the counting notes don't.
  const commentNote = r.notes.find((n) => /comment/i.test(n));
  if (commentNote && (r.verdict === 'fit' || r.verdict === 'quote')) m.text.splice(2, 0, commentNote);
  await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.FORM_FROM, to: [email], reply_to: env.FORM_TO!.split(',')[0].trim(), subject: m.subject, text: [...m.text, '—\nPageStack · https://pagestack.dev'].join('\n\n') }),
    signal: AbortSignal.timeout(10_000),
  });
}

export { PRICES };
