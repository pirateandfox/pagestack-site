// POST /api/form: the site's forms. See src/lib/form-server.ts for what it does and the settings it reads.
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { handleForm, type FormEnv } from '../lib/form-server';

export const prerender = false;
export const POST: APIRoute = ({ request }) => handleForm(request, env as FormEnv, 'send');
