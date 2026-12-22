import { next } from "@vercel/edge";
import { PAGE_SEO, SITE_URL, SITE_NAME, OG_IMAGE, DEFAULT_TITLE, DEFAULT_DESCRIPTION } from "./src/lib/seo";
import { LEGAL_DOCS, type LegalDoc } from "./src/lib/legal";
import { OPT_OUT_COUNTRIES, REGION_COOKIE, renewedConsent, sharedDomain } from "./src/lib/consent";

/* ─── Link previews for a client-rendered SPA ──────────────────────────────
 * Social scrapers (Slack, LinkedIn, iMessage, WhatsApp…) and most AI crawlers
 * don't run JavaScript, so every URL used to show the homepage's Open Graph
 * card. This middleware serves those crawlers the SAME index.html with the
 * page's real <title>/description/OG/Twitter/canonical already in the <head>.
 *
 * Not cloaking: the values come from the exact same sources the client-side
 * <Seo> component uses (PAGE_SEO → seo_meta overrides → blog_posts), so a
 * crawler sees precisely what a browser sees once React hydrates. This is
 * Google's documented "dynamic rendering" pattern.
 *
 * Visitors fall straight through to the normal SPA, with one exception: the
 * legal pages carry their full text for everyone. App reviewers check those
 * URLs with user agents we can't list, so there's nothing to detect.
 * Every failure path also falls through: a preview is never worth an outage.
 */

export const config = {
  // Skip /api, the admin, hashed build assets, and anything with a file
  // extension (robots.txt, sitemap.xml, images…).
  matcher: ["/((?!api/|admin|build/|assets/|brandfonts/|.*\\.).*)"],
};

const BOTS =
  /(facebookexternalhit|facebookcatalog|facebot|twitterbot|linkedinbot|slackbot|slack-imgproxy|whatsapp|telegrambot|discordbot|pinterest(bot)?|redditbot|applebot|skypeuripreview|vkshare|embedly|iframely|quora link preview|nuzzel|bitlybot|flipboard|tumblr|mastodon|bluesky|googlebot|google-inspectiontool|bingbot|duckduckbot|yandex(bot)?|baiduspider|gptbot|chatgpt-user|oai-searchbot|perplexitybot|claudebot|claude-web|anthropic-ai|google-extended|ccbot|bytespider|amazonbot|meta-externalagent|cohere-ai|diffbot|w3c_validator)/i;

const LOOP_HEADER = "x-airea-prerender";

const esc = (s: string) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const trim = (s: string, n: number) => {
  const v = String(s ?? "").replace(/\s+/g, " ").trim();
  return v.length <= n ? v : `${v.slice(0, n - 1).trimEnd()}…`;
};

type Meta = { title: string; description: string; url: string; image: string; type: string; noindex?: boolean; jsonLd?: unknown[]; bodyHtml?: string };

/** Small, dependency-free Supabase REST read. Never throws. */
async function sb<T>(path: string): Promise<T[]> {
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return [];
  try {
    const res = await fetch(`${url}/rest/v1/${path}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(2500),
    });
    return res.ok ? ((await res.json()) as T[]) : [];
  } catch {
    return [];
  }
}


/* Minimal markdown → HTML for crawler bodies. Escapes everything first, then
 * applies just the transforms help answers use (paragraphs, headings, lists,
 * bold, links). Non-JS crawlers — most AI bots — read THIS, so FAQ answers
 * are genuinely indexable instead of an empty SPA shell. */
function mdHtml(md: string): string {
  const inlined = (t: string) =>
    esc(t)
      .replace(/!\[[^\]]*\]\s*\([^)]*\)/g, "")
      .replace(/\[([^\]]+)\]\s*\(([^)\s]+)\)/g, '<a href="$2">$1</a>')
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  return md
    .split(/\n{2,}/)
    .map((b) => {
      const t = b.trim();
      if (!t) return "";
      if (/^###\s/.test(t)) return `<h3>${inlined(t.replace(/^###\s+/, ""))}</h3>`;
      if (/^##\s/.test(t)) return `<h2>${inlined(t.replace(/^##\s+/, ""))}</h2>`;
      if (/^#\s/.test(t)) return `<h2>${inlined(t.replace(/^#\s+/, ""))}</h2>`;
      if (/^[-*]\s/m.test(t))
        return `<ul>${t.split(/\n/).filter((l) => /^[-*]\s/.test(l.trim())).map((l) => `<li>${inlined(l.trim().replace(/^[-*]\s+/, ""))}</li>`).join("")}</ul>`;
      // a hosted-video link on its own line: bots get a real link, humans get
      // the embedded player from the React renderer
      if (/^https?:\/\/\S+$/.test(t) && /(youtube\.com|youtu\.be|vimeo\.com|loom\.com)/i.test(t))
        return `<p><a href="${esc(t)}">${esc(t)}</a></p>`;
      if (/^\d+[.)]\s/m.test(t))
        return `<ol>${t.split(/\n/).filter((l) => /^\d+[.)]\s/.test(l.trim())).map((l) => `<li>${inlined(l.trim().replace(/^\d+[.)]\s+/, ""))}</li>`).join("")}</ol>`;
      return `<p>${inlined(t.replace(/\n/g, " "))}</p>`;
    })
    .filter(Boolean)
    .join("\n");
}

const answerPlain = (md: string, max: number) =>
  trim(md.replace(/!\[[^\]]*\]\s*\([^)]*\)/g, "").replace(/\[([^\]]+)\]\s*\([^)]*\)/g, "$1").replace(/[#>*`_-]+/g, " "), max);

/** A legal page as static HTML. Same markup as src/pages/PrivacyPolicy.tsx and
 * TermsOfService.tsx, so nothing jumps when the app takes over. Text edited in
 * the admin wins; if the database can't be reached, the text in code is used. */
async function legalHtml(doc: LegalDoc): Promise<string> {
  const rows = await sb<{ key: string; value: unknown }>(`published_content?key=like.${doc.prefix}.*&select=key,value`);
  const live = new Map(rows.map((r) => [r.key, String(r.value ?? "")]));
  const text = (key: string, fallback: string) => esc(live.get(key) ?? fallback);
  const eyebrow = text(`${doc.prefix}.eyebrow`, "Legal").trim();
  const sections = doc.sections
    .map(
      (s, i) =>
        `<article class="px-6 py-7 md:px-8 md:py-8">` +
        `<h2 class="font-display text-[clamp(24px,3vw,34px)] leading-tight tracking-[-0.01em] text-ink">${text(`${doc.prefix}.section${i}.title`, s.title)}</h2>` +
        `<p class="mt-3 whitespace-pre-line text-[15px] leading-relaxed text-ink-2">${text(`${doc.prefix}.section${i}.body`, s.body)}</p>` +
        `</article>`
    )
    .join("\n");
  const others = Object.entries(LEGAL_DOCS)
    .filter(([, d]) => d !== doc)
    .map(([path, d]) => ` · <a href="${path}">${esc(d.title)}</a>`)
    .join("");
  return (
    `<main><section class="relative overflow-hidden pb-24 pt-32 md:pt-40"><div class="wrap">` +
    `<div class="mx-auto max-w-3xl text-center">` +
    `<div class="flex justify-center">` +
    (eyebrow &&
      `<span class="inline-flex items-center gap-2 rounded-full border border-line-2 bg-white/70 px-3.5 py-1.5 text-[12.5px] font-medium text-ink-2"><span class="h-1.5 w-1.5 rounded-full bg-blue"></span>${eyebrow}</span>`) +
    `</div>` +
    `<h1 class="mt-6 font-display text-[clamp(40px,6vw,72px)] leading-[1.02] tracking-[-0.02em] text-ink">${text(`${doc.prefix}.title`, doc.title)}</h1>` +
    `<p class="mt-5 font-mono text-[12px] uppercase tracking-wider text-ink-3">${text(`${doc.prefix}.updated`, doc.updated)}</p>` +
    `</div>` +
    `<div class="mx-auto mt-14 max-w-3xl overflow-hidden rounded-3xl border border-line bg-white shadow-soft">` +
    `<div class="border-b border-line bg-paper px-6 py-6 md:px-8"><p class="text-[15px] leading-relaxed text-ink-2">${text(doc.introKey, doc.intro)}</p></div>` +
    `<div class="divide-y divide-line">${sections}</div></div>` +
    `<p class="mt-10 text-center text-[14px] text-ink-2"><a href="/">${SITE_NAME}</a>${others}</p>` +
    `</div></section></main>`
  );
}

const crumbLd = (trail: { name: string; path: string }[]) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: trail.map((t, i) => ({
    "@type": "ListItem",
    position: i + 1,
    name: t.name,
    item: `${SITE_URL}${t.path}`,
  })),
});

const faqLd = (items: { question: string; answer: string }[]) => ({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: items.map((it) => ({
    "@type": "Question",
    name: it.question,
    acceptedAnswer: { "@type": "Answer", text: answerPlain(it.answer, 1200) },
  })),
});

type FaqRow = { slug: string; question: string; answer: string; categories: string[] };
type FaqCatRow = { slug: string; name: string; description: string | null };

async function resolveMeta(pathname: string): Promise<Meta> {
  const canonical = pathname === "/" ? `${SITE_URL}/` : `${SITE_URL}${pathname.replace(/\/+$/, "")}`;

  // ── a blog post: title/excerpt/cover come from the post itself
  const blog = pathname.match(/^\/blog\/([^/]+)\/?$/);
  if (blog) {
    const slug = decodeURIComponent(blog[1]);
    const [post] = await sb<Record<string, string | null>>(
      `blog_posts?slug=eq.${encodeURIComponent(slug)}&status=eq.published&select=title,excerpt,seo_title,seo_description,cover_image&limit=1`
    );
    if (post) {
      return {
        title: `${post.seo_title || post.title} — ${SITE_NAME}`,
        description: trim(post.seo_description || post.excerpt || DEFAULT_DESCRIPTION, 200),
        url: canonical,
        image: post.cover_image || OG_IMAGE,
        type: "article",
      };
    }
  }


  // ── help center: hub, category pages, and standalone question pages all
  // carry FAQPage JSON-LD plus a real HTML body — the "help pages for LLMs"
  // requirement. Content comes from the same tables the site renders.
  if (pathname === "/faq") {
    const tops = await sb<FaqRow>(`faq_items?top=eq.true&status=eq.published&select=slug,question,answer,categories&order=sort`);
    if (tops.length) {
      const base = PAGE_SEO[pathname] ?? { title: DEFAULT_TITLE, description: DEFAULT_DESCRIPTION };
      return {
        title: base.title,
        description: base.description,
        url: canonical,
        image: OG_IMAGE,
        type: "website",
        jsonLd: [faqLd(tops), crumbLd([{ name: "Home", path: "/" }, { name: "Help Center", path: "/faq" }])],
        bodyHtml:
          `<main><h1>AIREA Studio Help Center</h1>` +
          tops.map((t) => `<h2><a href="${esc(`${SITE_URL}/faq/${t.slug}`)}">${esc(t.question)}</a></h2>${mdHtml(t.answer)}`).join("") +
          `</main>`,
      };
    }
  }
  const faq = pathname.match(/^\/faq\/([^/]+)\/?$/);
  if (faq) {
    const slug = decodeURIComponent(faq[1]);
    const [cat] = await sb<FaqCatRow>(`faq_categories?slug=eq.${encodeURIComponent(slug)}&select=slug,name,description&limit=1`);
    if (cat) {
      const items = await sb<FaqRow>(
        `faq_items?categories=cs.%7B${encodeURIComponent(cat.slug)}%7D&status=eq.published&select=slug,question,answer,categories&order=sort`
      );
      return {
        title: `${cat.name} — ${SITE_NAME} Help Center`,
        description: trim(cat.description || `Answers about ${cat.name.toLowerCase()} from the ${SITE_NAME} help center.`, 200),
        url: canonical,
        image: OG_IMAGE,
        type: "website",
        jsonLd: [faqLd(items), crumbLd([{ name: "Home", path: "/" }, { name: "Help Center", path: "/faq" }, { name: cat.name, path: `/faq/${cat.slug}` }])],
        bodyHtml:
          `<main><h1>${esc(cat.name)}</h1>` +
          (cat.description ? `<p>${esc(cat.description)}</p>` : "") +
          `<ul>` + items.map((it) => `<li><a href="${esc(`${SITE_URL}/faq/${it.slug}`)}">${esc(it.question)}</a></li>`).join("") + `</ul></main>`,
      };
    }
    const [item] = await sb<FaqRow>(
      `faq_items?slug=eq.${encodeURIComponent(slug)}&status=eq.published&select=slug,question,answer,categories&limit=1`
    );
    if (item) {
      return {
        title: `${item.question} — ${SITE_NAME}`,
        description: answerPlain(item.answer, 200),
        url: canonical,
        image: OG_IMAGE,
        type: "website",
        jsonLd: [faqLd([item]), crumbLd([{ name: "Home", path: "/" }, { name: "Help Center", path: "/faq" }, { name: item.question, path: `/faq/${item.slug}` }])],
        bodyHtml:
          `<main><p><a href="${esc(`${SITE_URL}/faq`)}">Help Center</a></p>` +
          `<h1>${esc(item.question)}</h1>${mdHtml(item.answer)}</main>`,
      };
    }
  }

  // ── a known route, plus any override the team set in the SEO console
  const base = PAGE_SEO[pathname] ?? { title: DEFAULT_TITLE, description: DEFAULT_DESCRIPTION };
  const meta: Meta = {
    title: base.title,
    description: base.description,
    url: canonical,
    image: OG_IMAGE,
    type: "website",
  };
  const legal = LEGAL_DOCS[pathname];
  const [[ov], bodyHtml] = await Promise.all([
    sb<Record<string, string | boolean | null>>(
      `seo_meta?path=eq.${encodeURIComponent(pathname)}&select=title,description,og_image,canonical,noindex&limit=1`
    ),
    legal ? legalHtml(legal) : undefined,
  ]);
  meta.bodyHtml = bodyHtml;
  if (ov) {
    if (ov.title) meta.title = String(ov.title);
    if (ov.description) meta.description = String(ov.description);
    if (ov.og_image) meta.image = String(ov.og_image);
    if (ov.canonical) meta.url = String(ov.canonical);
    if (ov.noindex) meta.noindex = true;
  }
  return meta;
}

/** Swap the managed head tags for this page's real ones. */
function inject(html: string, m: Meta): string {
  const managed =
    /<(?:title)[^>]*>[\s\S]*?<\/title>|<meta[^>]*(?:name|property)=["'](?:description|og:title|og:description|og:url|og:image|og:type|twitter:title|twitter:description|twitter:image)["'][^>]*>|<link[^>]*rel=["']canonical["'][^>]*>/gi;

  const block = [
    `<title>${esc(m.title)}</title>`,
    `<meta name="description" content="${esc(m.description)}" />`,
    `<link rel="canonical" href="${esc(m.url)}" />`,
    `<meta property="og:type" content="${esc(m.type)}" />`,
    `<meta property="og:url" content="${esc(m.url)}" />`,
    `<meta property="og:title" content="${esc(m.title)}" />`,
    `<meta property="og:description" content="${esc(m.description)}" />`,
    `<meta property="og:image" content="${esc(m.image)}" />`,
    `<meta name="twitter:title" content="${esc(m.title)}" />`,
    `<meta name="twitter:description" content="${esc(m.description)}" />`,
    `<meta name="twitter:image" content="${esc(m.image)}" />`,
    m.noindex ? `<meta name="robots" content="noindex, nofollow" />` : "",
    ...(m.jsonLd ?? []).map((ld) => `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>`),
  ]
    .filter(Boolean)
    .join("\n    ");

  // Replacer functions, not strings: page text can contain "$&"-style patterns.
  let out = html.replace(managed, "").replace("</head>", () => `    ${block}\n  </head>`);
  // Real page content for anyone who doesn't run JS. It goes INSIDE #root, where
  // the live app replaces it. The <noscript> homepage summary would then be a
  // second <h1> about something else, so it goes.
  if (m.bodyHtml) {
    out = out
      .replace(/<div id="root">\s*<\/div>/, () => `<div id="root">${m.bodyHtml}</div>`)
      .replace(/<noscript>[\s\S]*?<\/noscript>/, "");
  }
  return out;
}

/** Consent cookies to send along with the page: the rule for where this visitor
 * is, so the banner and tags don't wait for a lookup, and their saved answer,
 * renewed. */
function consentCookies(request: Request, host: string): [string, string][] {
  const sent = request.headers.get("cookie") || "";
  const country = request.headers.get("x-vercel-ip-country") || "";
  const region = `${REGION_COOKIE}=${OPT_OUT_COUNTRIES.includes(country) ? "opt-out" : "opt-in"}`;
  return [sent.includes(region) ? null : `${region}; Max-Age=2592000`, renewedConsent(sent)]
    .filter((c) => c !== null)
    .map((c) => ["set-cookie", `${c}; Path=/; SameSite=Lax; Secure${sharedDomain(host)}`]);
}

export default async function middleware(request: Request) {
  // Our own fetch of index.html below re-enters the edge — bail immediately.
  if (request.headers.get(LOOP_HEADER)) return next();

  const url = new URL(request.url);
  const pathname = url.pathname.replace(/\/+$/, "") || "/";
  const isBot = BOTS.test(request.headers.get("user-agent") || "");
  const isLegal = pathname in LEGAL_DOCS;
  const cookies = consentCookies(request, url.hostname);
  if (!isBot && !isLegal) return next({ headers: cookies });

  try {
    const [shell, meta] = await Promise.all([
      fetch(new URL("/index.html", url.origin), {
        headers: { [LOOP_HEADER]: "1" },
        signal: AbortSignal.timeout(3000),
      }).then((r) => (r.ok ? r.text() : "")),
      resolveMeta(pathname),
    ]);
    if (!shell) return next({ headers: cookies });

    const headers = new Headers(cookies);
    headers.set("content-type", "text/html; charset=utf-8");
    // Never for shared caches: the cookies are the visitor's own, and outside the
    // legal pages the body is bot-specific too.
    headers.set("cache-control", isLegal ? "private, max-age=0, must-revalidate" : "no-store");
    if (!isLegal) headers.set("vary", "user-agent");
    headers.set("x-airea-prerendered", "1");
    return new Response(inject(shell, meta), { status: 200, headers });
  } catch {
    return next({ headers: cookies }); // never let a preview break the page
  }
}
