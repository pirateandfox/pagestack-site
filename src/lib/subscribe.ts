// The newsletter box on the PageStack editor's welcome card (shown once, after a site is set up)
// posts here, and only when the person ticks it. It sends just { email, source }: nothing about the
// site. The address joins the PageStack news list in Stack.
import { STACK } from './stack-ids.ts';
import { stack } from './stack-api.ts';

export const SUBSCRIBE_TAGS = ['pagestack-news', 'pagestack-source-editor'];
const EMAIL_RE = /^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$/;

export interface SubscribeEnv { STACK_API_KEY?: string }

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' };
const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...cors } });

export function subscribeOptions(): Response { return new Response(null, { status: 204, headers: cors }); }

export async function handleSubscribe(request: Request, env: SubscribeEnv): Promise<Response> {
  if (Number(request.headers.get('content-length') ?? 0) > 2048) return answer(413, { error: 'Too large.' });
  const body = await request.json().catch(() => null) as { email?: unknown; source?: unknown } | null;
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!EMAIL_RE.test(email)) return answer(400, { error: 'Enter an email address.' });
  if (!env.STACK_API_KEY) { console.error('[subscribe] STACK_API_KEY is not set'); return answer(503, { error: 'Not available just now.' }); }
  try {
    const up = await stack(env.STACK_API_KEY, 'POST', '/contacts/upsert', { locationId: STACK.locationId, email, source: 'PageStack editor' });
    const id: string = up.contact?.id;
    if (!id) throw new Error('upsert returned no contact id');
    await stack(env.STACK_API_KEY, 'POST', `/contacts/${id}/tags`, { tags: SUBSCRIBE_TAGS });
    return answer(200, { ok: true });
  } catch (e) {
    console.error('[subscribe]', e);
    return answer(502, { error: 'Could not sign you up just now.' });
  }
}
