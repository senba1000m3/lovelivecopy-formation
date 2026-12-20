import type { Plugin } from "vite";
import songs from "./public/songs/index.json";

type Song = (typeof songs)[number];
const escape = (value: string) => value.replaceAll("&", "&amp;").replaceAll('"', "&quot;")
  .replaceAll("<", "&lt;").replaceAll(">", "&gt;");

function previewHtml(template: string, song: Song, base: URL, home = false) {
  if (![song.id, song.youtubeId].every(id => typeof id === "string" && /^[\w-]+$/.test(id))) {
    throw new Error("Invalid song ID in songs/index.json");
  }
  const path = `songs/${song.id}/`;
  const url = escape(new URL(home ? "./" : path, base).href);
  const title = home ? "Formation Studio" : escape(`${song.title} / ${song.artist}`);
  const description = home ? "動画と連動する2D・3Dフォーメーションでダンスを練習できます。" : escape(`${song.artist}のダンスを、動画と連動する2D・3Dフォーメーションで練習できます。`);
  const image = `https://i.ytimg.com/vi/${song.youtubeId}/maxresdefault.jpg`;
  const head = `<title>${home ? title : title + " | Formation Studio"}</title>
    <link rel="canonical" href="${url}" />
    <meta name="description" content="${description}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Formation Studio" />
    <meta property="og:locale" content="ja_JP" />
    <meta property="og:url" content="${url}" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${description}" />
    <meta property="og:image" content="${image}" />
    <meta property="og:image:alt" content="${title}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${title}" />
    <meta name="twitter:description" content="${description}" />
    <meta name="twitter:image" content="${image}" />`;
  const html = template.replace(/<title>.*?<\/title>/, () => head);
  if (html === template) throw new Error("Missing page title");
  return html;
}

export function songPreviews(basePath: string, siteOrigin = "https://formation.kannkannna.com"): Plugin {
  const base = new URL(basePath.endsWith("/") ? basePath : basePath + "/", siteOrigin);
  return {
    name: "song-previews",
    enforce: "post",
    transformIndexHtml(html, ctx) {
      if (!ctx.server || !songs.length) return;
      const request = new URL(ctx.originalUrl ?? ctx.path, base);
      const id = /\/songs\/([\w-]+)\/?$/.exec(request.pathname)?.[1] ?? request.searchParams.get("song");
      const song = songs.find(s => s.id === id);
      return previewHtml(html, song ?? songs[0], base, !song);
    },
    generateBundle(_, bundle) {
      const index = bundle["index.html"];
      if (!index || index.type !== "asset" || !songs.length) return;
      const html = typeof index.source === "string" ? index.source : new TextDecoder().decode(index.source);
      for (const song of songs) {
        this.emitFile({
          type: "asset",
          fileName: `songs/${song.id}/index.html`,
          source: previewHtml(html, song, base),
        });
      }
      index.source = previewHtml(html, songs[0], base, true);
    },
  };
}
