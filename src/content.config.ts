import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { docsLoader } from '@astrojs/starlight/loaders';
import { docsSchema } from '@astrojs/starlight/schema';
import { articleSchema, eventSchema } from './lib/schemas';

// Two Markdown folders, edited in the editor under Journal and Events. Each file is one item; its
// file name is its URL (/journal/<name>/, /events/<name>/). Their dates are read by lib/dates.ts; Astro
// caches the result until this file changes, so change it too if you change how dates are read or
// what lib/schemas.ts accepts (last: repeating events).
const articles = defineCollection({ loader: glob({ pattern: '**/*.md', base: './src/content/articles' }), schema: articleSchema });
const events = defineCollection({ loader: glob({ pattern: '**/*.md', base: './src/content/events' }), schema: eventSchema });

// The docs (/docs/): Markdown kept in the PageStack repo's docs/ folder, copied in by
// scripts/sync-docs.mjs before dev and build. Starlight renders them.
const docs = defineCollection({ loader: docsLoader(), schema: docsSchema() });

export const collections = { articles, events, docs };
