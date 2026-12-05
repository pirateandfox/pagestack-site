// POST /api/site-check: the free WordPress site check on /wordpress. See src/lib/site-check-server.ts.
import type { APIRoute } from 'astro';
import { env, waitUntil } from 'cloudflare:workers';
import { handleSiteCheck, type SiteCheckEnv } from '../lib/site-check-server';

export const prerender = false;
export const POST: APIRoute = ({ request }) => handleSiteCheck(request, env as SiteCheckEnv, (p) => waitUntil(p));
