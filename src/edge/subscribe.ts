// POST /api/subscribe: the PageStack editor's opt-in for PageStack news. See src/lib/subscribe.ts.
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { handleSubscribe, subscribeOptions, type SubscribeEnv } from '../lib/subscribe';

export const prerender = false;
export const POST: APIRoute = ({ request }) => handleSubscribe(request, env as SubscribeEnv);
export const OPTIONS: APIRoute = () => subscribeOptions();
