import fs from "fs";
import path from "path";
import { execSync } from "child_process";
import { createClient } from "@supabase/supabase-js";
import { BLOG_SLUG_REDIRECTS } from "../src/lib/blogSlugs.ts";
import { BLOG_ARTICLES } from "../src/data/blogArticles.ts";

function loadEnv() {
  const envPath = path.resolve(process.cwd(), ".env");
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, "utf8").split("\n");
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const idx = trimmed.indexOf("=");
      if (idx !== -1) {
        const key = trimmed.slice(0, idx).trim();
        const val = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
        if (!process.env[key]) process.env[key] = val;
      }
    }
  }
}
if (!process.env.NETLIFY) {
  loadEnv();
}

const supabaseUrl = process.env.VITE_SUPABASE_URL || "";
const anonKey = process.env.VITE_SUPABASE_ANON_KEY || "";

const supabase =
  supabaseUrl && anonKey && !supabaseUrl.includes("placeholder")
    ? createClient(supabaseUrl, anonKey)
    : null;
const today = new Date().toISOString().slice(0, 10);
const publicPath = path.join(process.cwd(), "public", "sitemap.xml");

function getGitLastMod(fileRelPath) {
  try {
    const full = path.resolve(process.cwd(), fileRelPath);
    if (!fs.existsSync(full)) return null;
    const out = execSync(`git log -1 --format=%cs -- "${fileRelPath}"`, {
      encoding: "utf8",
      stdio: ["pipe", "pipe", "ignore"],
    }).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(out)) return out;
  } catch {
    // Ignore git lookup error on shallow / non-git build environments
  }
  return null;
}

function readExistingSitemapLastmods() {
  const map = new Map();
  if (!fs.existsSync(publicPath)) return map;
  try {
    const xml = fs.readFileSync(publicPath, "utf8");
    const blocks = xml.match(/<url>[\s\S]*?<\/url>/g) || [];
    for (const block of blocks) {
      const locMatch = block.match(/<loc>(.*?)<\/loc>/);
      const modMatch = block.match(/<lastmod>(\d{4}-\d{2}-\d{2})<\/lastmod>/);
      if (locMatch && modMatch) {
        map.set(locMatch[1].trim(), modMatch[1].trim());
      }
    }
  } catch {
    // Ignore malformed existing sitemap
  }
  return map;
}

const FRENCH_MONTHS = {
  janvier: "01",
  fevrier: "02",
  février: "02",
  mars: "03",
  avril: "04",
  mai: "05",
  juin: "06",
  juillet: "07",
  aout: "08",
  août: "08",
  septembre: "09",
  octobre: "10",
  novembre: "11",
  decembre: "12",
  décembre: "12",
};

function parseArticleDateToIso(dateStr) {
  if (!dateStr) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(dateStr)) return dateStr.slice(0, 10);
  const m = dateStr.trim().match(/^(\d{1,2})\s+([A-Za-zÀ-ÿ]+)\s+(\d{4})$/);
  if (!m) return null;
  const day = m[1].padStart(2, "0");
  const month = FRENCH_MONTHS[m[2].toLowerCase()];
  if (!month) return null;
  return `${m[3]}-${month}-${day}`;
}

const staticUrls = [
  { loc: "https://bylz.fr/", priority: "1.0", changefreq: "daily", file: "src/pages/LandingPage.tsx" },
  { loc: "https://bylz.fr/tarifs", priority: "0.9", changefreq: "weekly", file: "src/pages/PricingPage.tsx" },
  { loc: "https://bylz.fr/fonctionnalites", priority: "0.9", changefreq: "weekly", file: "src/pages/FeaturesPage.tsx" },
  { loc: "https://bylz.fr/conformite", priority: "0.9", changefreq: "weekly", file: "src/pages/SecurityCompliancePage.tsx" },
  { loc: "https://bylz.fr/facturation-electronique", priority: "0.9", changefreq: "weekly", file: "src/pages/FacturationElectroniquePage.tsx" },
  { loc: "https://bylz.fr/outils/simulateur-urssaf", priority: "0.9", changefreq: "weekly", file: "src/pages/outils/SimulateurUrssafPage.tsx" },
  { loc: "https://bylz.fr/outils/simulateur-seuil-tva", priority: "0.9", changefreq: "weekly", file: "src/pages/outils/SimulateurTvaPage.tsx" },
  { loc: "https://bylz.fr/outils/modele-facture-gratuit", priority: "0.9", changefreq: "weekly", file: "src/pages/outils/ModeleFacturePage.tsx" },
  { loc: "https://bylz.fr/blog", priority: "0.8", changefreq: "daily", file: "src/pages/BlogListPage.tsx" },
  { loc: "https://bylz.fr/contact", priority: "0.6", changefreq: "monthly", file: "src/pages/ContactPage.tsx" },
  { loc: "https://bylz.fr/mentions-legales", priority: "0.3", changefreq: "yearly", file: "src/pages/MentionsLegalesPage.tsx" },
  { loc: "https://bylz.fr/cgu", priority: "0.3", changefreq: "yearly", file: "src/pages/CGUPage.tsx" },
  { loc: "https://bylz.fr/confidentialite", priority: "0.3", changefreq: "yearly", file: "src/pages/ConfidentialitePage.tsx" },
];

async function generateSitemap() {
  console.log("Generating sitemap.xml...");

  const isStrictSupabase =
    process.env.STRICT_SUPABASE_BUILD === "true" || process.env.STRICT_SUPABASE_BUILD === true;

  if (isStrictSupabase && (!supabaseUrl || !anonKey || supabaseUrl.includes("placeholder"))) {
    console.error(
      "FATAL [generate_sitemap]: STRICT_SUPABASE_BUILD=true mais les variables VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY sont manquantes."
    );
    process.exit(1);
  }

  const existingLastmods = readExistingSitemapLastmods();
  const blogMap = new Map();
  const fallbackBlogGitDate = getGitLastMod("src/data/blogArticles.ts") || today;

  // Populate from static blog articles using each article's own updatedAt / publication date
  for (const art of BLOG_ARTICLES) {
    const slug = BLOG_SLUG_REDIRECTS[art.slug] || art.slug;
    const loc = `https://bylz.fr/blog/${slug}`;
    const articleDate =
      parseArticleDateToIso(art.updatedAt) ||
      parseArticleDateToIso(art.date) ||
      existingLastmods.get(loc) ||
      fallbackBlogGitDate;
    blogMap.set(slug, {
      loc,
      lastmod: articleDate,
      priority: "0.7",
      changefreq: "monthly",
    });
  }

  if (supabase) {
    try {
      const fetchPromise = supabase
        .from("blog_posts")
        .select("slug, updated_at, published_at")
        .eq("status", "published");
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error("Supabase query timeout")), 4000)
      );
      const { data: posts, error } = await Promise.race([fetchPromise, timeoutPromise]);

      if (error) {
        throw new Error(error.message);
      }

      if (posts && posts.length > 0) {
        for (const p of posts) {
          const canonicalSlug = BLOG_SLUG_REDIRECTS[p.slug] || p.slug;
          const loc = `https://bylz.fr/blog/${canonicalSlug}`;
          const dbLastmod = (p.updated_at || p.published_at || "").slice(0, 10);
          blogMap.set(canonicalSlug, {
            loc,
            lastmod: /^\d{4}-\d{2}-\d{2}$/.test(dbLastmod)
              ? dbLastmod
              : blogMap.get(canonicalSlug)?.lastmod || existingLastmods.get(loc) || fallbackBlogGitDate,
            priority: "0.7",
            changefreq: "monthly",
          });
        }
      } else if (isStrictSupabase) {
        console.error(
          "FATAL [generate_sitemap]: STRICT_SUPABASE_BUILD=true mais la table blog_posts n'a renvoyé aucun article publié."
        );
        process.exit(1);
      } else {
        console.warn(
          "AVERTISSEMENT [generate_sitemap]: La table blog_posts n'a renvoyé aucun article publié. Repli sur src/data/blogArticles.ts."
        );
      }
    } catch (err) {
      if (isStrictSupabase) {
        console.error(
          "FATAL [generate_sitemap]: STRICT_SUPABASE_BUILD=true mais la requête sur la table blog_posts a échoué :",
          err.message
        );
        process.exit(1);
      }
      console.warn(
        "AVERTISSEMENT [generate_sitemap]: Impossible de joindre la base distante (" +
          (process.env.CONTEXT || "local") +
          "). Repli sur src/data/blogArticles.ts :",
        err.message
      );
    }
  } else {
    console.warn(
      "AVERTISSEMENT [generate_sitemap]: Supabase non configuré en contexte (" +
        (process.env.CONTEXT || "local") +
        "). Repli sur la copie statique src/data/blogArticles.ts."
    );
  }

  const resolvedStaticUrls = staticUrls.map((u) => {
    const gitDate = u.file ? getGitLastMod(u.file) : null;
    const prevDate = existingLastmods.get(u.loc);
    return {
      loc: u.loc,
      lastmod: gitDate || prevDate || today,
      changefreq: u.changefreq,
      priority: u.priority,
    };
  });

  const allUrls = [...resolvedStaticUrls, ...Array.from(blogMap.values())];

  let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
  xml += `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;

  for (const url of allUrls) {
    xml += `  <url>\n`;
    xml += `    <loc>${url.loc}</loc>\n`;
    xml += `    <lastmod>${url.lastmod || today}</lastmod>\n`;
    xml += `    <changefreq>${url.changefreq}</changefreq>\n`;
    xml += `    <priority>${url.priority}</priority>\n`;
    xml += `  </url>\n`;
  }

  xml += `</urlset>\n`;

  fs.writeFileSync(publicPath, xml, "utf8");
  console.log(`sitemap.xml generated successfully with ${allUrls.length} URLs!`);
}

generateSitemap();
