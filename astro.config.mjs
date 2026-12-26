import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
import site from "./src/data/site.json" with { type: "json" };
import { locales } from "./src/locales.mjs";

// The editor (PageStack) loads only when asked for: `EDITOR=dev astro dev` (npm run dev:editor)
// locally, and `EDITOR=1 astro build` (npm run build) for the site on Cloudflare: one Worker that
// serves the built site as static files and runs the editor at /edit, plus the site's own
// endpoints (forms, the site check, the news opt-in). Plain `astro dev` / `astro build` never import it.
// Explicit values only: $EDITOR is also the shell's default text editor.
const editor = process.env.EDITOR === "dev" || process.env.EDITOR === "1";
const deployed = process.env.EDITOR === "1";
const { default: pagestack } = editor ? await import("@pirateandfox/pagestack") : {};
const { default: cloudflare } = deployed ? await import("@astrojs/cloudflare") : {};

/**
 * /blocks: every block in the library, one after another, with a labelled bar above each and a
 * theme switcher. It exists while developing and in the editor, never in the public build.
 */
function allBlocksPage() {
  return {
    name: "starter:all-blocks",
    hooks: {
      "astro:config:setup": ({ command, injectRoute }) => {
        if (command === "dev" || editor) {
          injectRoute({ pattern: deployed ? "/edit/blocks" : "/blocks", entrypoint: "./src/editor/AllBlocks.astro", prerender: false });
        }
        if (deployed) {
          // The site's own endpoints, run by the Worker (they were Pages Functions).
          injectRoute({ pattern: "/api/form", entrypoint: "./src/edge/form.ts", prerender: false });
          injectRoute({ pattern: "/api/site-check", entrypoint: "./src/edge/site-check.ts", prerender: false });
          injectRoute({ pattern: "/api/subscribe", entrypoint: "./src/edge/subscribe.ts", prerender: false });
        } else if (command === "dev") {
          // Forms post here instead of the live send function: printed, never sent.
          injectRoute({ pattern: "/api/form", entrypoint: "./src/editor/form-dev.ts", prerender: false });
        }
      },
    },
  };
}

export default defineConfig({
  session: false, // PageStack keeps no Astro sessions; without this the Cloudflare adapter adds a SESSION KV binding that preview builds can't provision
  site: "https://pagestack.dev",
  output: "static",
  devToolbar: { enabled: false },
  trailingSlash: "ignore",
  ...(cloudflare ? { adapter: cloudflare({ prerenderEnvironment: "node", imageService: "passthrough" }) } : {}),
  integrations: [
    allBlocksPage(),
    // The docs at /docs/: Markdown from the PageStack repo, copied in by scripts/sync-docs.mjs.
    starlight({
      title: "PageStack",
      description: "How PageStack works, how to build a site with it, how to deploy the editor, and every option.",
      logo: { light: "./src/assets/logo.svg", dark: "./src/assets/logo-on-dark.svg" },
      favicon: "/favicon.svg",
      social: [{ icon: "github", label: "GitHub", href: "https://github.com/pirateandfox/pagestack" }],
      editLink: { baseUrl: "https://github.com/pirateandfox/pagestack/edit/main/" },
      customCss: ["./src/styles/docs.css"],
      // The site has its own pages; Starlight's 404 would replace the site's.
      disable404Route: true,
      lastUpdated: false,
      sidebar: [
        { label: "Introduction", link: "/docs/" },
        { label: "Start here", items: [{ autogenerate: { directory: "docs/start" } }] },
        { label: "Build a site", items: [{ autogenerate: { directory: "docs/build" } }] },
        { label: "Using the editor", items: [{ autogenerate: { directory: "docs/editor" } }] },
        { label: "Deploy", items: [{ autogenerate: { directory: "docs/deploy" } }] },
        { label: "Go live", items: [{ autogenerate: { directory: "docs/live" } }] },
        { label: "Reference", items: [{ autogenerate: { directory: "docs/reference" } }] },
      ],
    }),
    ...(editor
      ? [
          pagestack({
            renderer: "./src/components/SectionPage.astro",
            sections: "./src/sections/index.ts",
            siteName: site.name,
            // Translated under Translations in the editor; the site reads the same list (src/i18n.ts).
            locales,
            // Locally: no sign-in, saves write straight to the working tree. On the site: sign in
            // with GitHub or a passkey; saves are commits to `develop`, and Publish puts them on
            // `main`, which the site is built from.
            auth: deployed ? "passkey" : "none",
            storage: deployed ? "github" : "local",
            github: { repo: "pirateandfox/pagestack-site", branch: "develop", live: "main" },
            // Articles and events open on their real page in the editor.
            previews: { articles: "./src/editor/previews/Article.astro", events: "./src/editor/previews/Event.astro" },
            // List pages that Browse shows with saved changes before they're published.
            liveRoutes: ["/"],
            // Starlight's pages, which aren't files in src/pages.
            reservedSlugs: ["docs"],
          }),
        ]
      : []),
  ],
});
