// Cloudflare Pages Function: POST /api/site-check. The free WordPress site check on /wordpress;
// see src/lib/site-check-server.ts for what it does and the settings it reads.
import { handleSiteCheck, type SiteCheckEnv } from '../../src/lib/site-check-server';

interface Ctx { request: Request; env: SiteCheckEnv; waitUntil(p: Promise<unknown>): void }
export const onRequestPost = (ctx: Ctx) => handleSiteCheck(ctx.request, ctx.env, (p) => ctx.waitUntil(p));
