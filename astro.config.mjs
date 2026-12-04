import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
import site from "./src/data/site.json" with { type: "json" };

// The editor (PageStack) loads only when asked for: `EDITOR=dev astro dev` (npm run dev:editor).
// Plain `astro dev` / `astro build` never import it, so the public site is fully static.
// Explicit values only: $EDITOR is also the shell's default text editor.
const editor = process.env.EDITOR === "dev" || process.env.EDITOR === "1";
const { default: pagestack } = editor ? await import("@pirateandfox/pagestack") : {};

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
          injectRoute({ pattern: "/blocks", entrypoint: "./src/editor/AllBlocks.astro", prerender: false });
          // Forms post here instead of the live send function: printed, never sent.
          injectRoute({ pattern: "/api/form", entrypoint: "./src/editor/form-dev.ts", prerender: false });
        }
      },
    },
  };
}

export default defineConfig({
  site: "https://pagestack.dev",
  output: "static",
  devToolbar: { enabled: false },
  trailingSlash: "ignore",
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
            // Local development: no login, saves write straight to the working tree.
            // For a deployed editor see https://pagestack.dev/docs/deploy/overview/.
            auth: "none",
            storage: "local",
            // Articles and events open on their real page in the editor.
            previews: { articles: "./src/editor/previews/Article.astro", events: "./src/editor/previews/Event.astro" },
            // List pages that show saved changes in a deployed editor without a redeploy.
            liveRoutes: ["/"],
            // Starlight's pages, which aren't files in src/pages.
            reservedSlugs: ["docs"],
          }),
        ]
      : []),
  ],
});
