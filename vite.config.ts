import { copyFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const pagesBase = env.VITE_SITE_BASE?.trim() || "/feira-delivery/";
  const siteUrl = env.VITE_SITE_URL?.trim() || "https://joaovitor123-dev.github.io/feira-delivery/";

  return {
  base: mode.startsWith("pages") ? pagesBase : "/",
  resolve: {
    alias: mode === "pages"
      ? [{
        find: /^\.\/entry$/,
        replacement: resolve(process.cwd(), "src/PublicPreviewApp.tsx"),
      }]
      : [],
  },
  plugins: [
    react(),
    {
      name: "public-pages-metadata",
      transformIndexHtml(html) {
        if (!mode.startsWith("pages")) return html;
        const isSupabaseBuild = mode === "pages-supabase";
        const title = isSupabaseBuild
          ? "Feira da Família | Frutas e verduras fresquinhas"
          : "Feira da Família | Vitrine em breve";
        const description = isSupabaseBuild
          ? "Peça frutas, verduras e legumes fresquinhos da Feira da Família. Entrega em casa ou retirada na feira."
          : "A Feira da Família está preparando sua vitrine online. Em breve você poderá conhecer nossa loja.";
        const page = html
          .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`)
          .replace(
            /<meta name="description"[^>]*>/,
            `<meta name="description" content="${description}" />`,
          );
        return page.replace(
          "</head>",
          `  <link rel="canonical" href="${siteUrl}" />\n  <meta property="og:title" content="${title}" />\n  <meta property="og:description" content="${description}" />\n  <meta property="og:url" content="${siteUrl}" />\n  <meta property="og:type" content="website" />\n</head>`,
        );
      },
      async closeBundle() {
        if (!mode.startsWith("pages")) return;
        await copyFile("dist/index.html", "dist/404.html");
        if (mode === "pages-supabase") {
          const adminPageDirectory = "dist/painel/feira-da-familia";
          await mkdir(adminPageDirectory, { recursive: true });
          await copyFile("dist/index.html", `${adminPageDirectory}/index.html`);
        }
      },
    },
  ],
  };
});
