import { useEffect, useState, lazy, Suspense } from "react";
import { useParams, Link, Navigate } from "react-router-dom";
import { ArrowLeft, Calendar, Clock, User, Sparkles, ArrowRight, ExternalLink, RefreshCw } from "lucide-react";
import { SEO } from "../components/seo/SEO";
import { MarketingNavbar } from "../components/marketing/MarketingNavbar";
import { MarketingFooter } from "../components/marketing/MarketingFooter";
import { BLOG_ARTICLES } from "../data/blogArticles";
import { fetchBlogPostBySlug } from "../lib/api";
import { sanitizeHtml } from "../lib/sanitizeHtml";
import { BLOG_SLUG_REDIRECTS, getCanonicalBlogSlug, getDbBlogSlug } from "../lib/blogSlugs";
import {
  normalizeBlogAuthor,
  normalizeBlogCategory,
  getOfficialSourcesForArticle,
  formatFrenchLongDate,
  sanitizeLegacyBlogHtml,
  type OfficialSource,
} from "../lib/blogHelpers";

const InvoiceModelConfigurator = lazy(() =>
  import("../components/tools/InvoiceModelConfigurator").then((m) => ({
    default: m.InvoiceModelConfigurator,
  }))
);

export function BlogPostPage() {
  const { slug } = useParams<{ slug: string }>();
  const redirectSlug = slug ? BLOG_SLUG_REDIRECTS[slug] : undefined;

  const [article, setArticle] = useState<{
    id?: string;
    slug: string;
    title: string;
    excerpt: string;
    category: string;
    author: string;
    authorRole?: string;
    date: string;
    updatedAt?: string;
    readTime: string;
    content: string;
    metaDescription?: string;
    coverImageUrl?: string;
    publishedAt?: string;
    createdAt?: string;
    officialSources: OfficialSource[];
  } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      if (!slug || redirectSlug) return;
      setLoading(true);
      const staticMatch = BLOG_ARTICLES.find((a) => a.slug === slug);
      try {
        const querySlug = getDbBlogSlug(slug);
        const dbPost = await fetchBlogPostBySlug(querySlug);
        if (dbPost) {
          const canonicalSlug = getCanonicalBlogSlug(dbPost.slug);
          const updatedAt = dbPost.updated_at || staticMatch?.updatedAt || dbPost.published_at || undefined;
          setArticle({
            id: dbPost.id,
            slug: canonicalSlug,
            title: dbPost.title,
            excerpt: dbPost.excerpt,
            category: normalizeBlogCategory(dbPost.category),
            author: normalizeBlogAuthor(dbPost.author),
            authorRole: dbPost.author_role || staticMatch?.authorRole || undefined,
            date: dbPost.published_at
              ? formatFrenchLongDate(dbPost.published_at) || "Récemment"
              : staticMatch?.date || "Récemment",
            updatedAt,
            readTime: dbPost.read_time,
            content: sanitizeLegacyBlogHtml(dbPost.content),
            metaDescription: dbPost.meta_description || dbPost.excerpt,
            coverImageUrl: dbPost.cover_image_url || "",
            publishedAt: dbPost.published_at || "",
            createdAt: dbPost.created_at || "",
            officialSources: getOfficialSourcesForArticle(
              canonicalSlug,
              dbPost.official_sources || staticMatch?.officialSources
            ),
          });
        } else if (staticMatch) {
          setArticle({
            slug: staticMatch.slug,
            title: staticMatch.title,
            excerpt: staticMatch.excerpt,
            category: normalizeBlogCategory(staticMatch.category),
            author: normalizeBlogAuthor(staticMatch.author),
            authorRole: staticMatch.authorRole,
            date: staticMatch.date,
            updatedAt: staticMatch.updatedAt,
            readTime: staticMatch.readTime,
            content: sanitizeLegacyBlogHtml(staticMatch.content),
            metaDescription: staticMatch.excerpt,
            coverImageUrl: "",
            publishedAt: staticMatch.updatedAt || "",
            createdAt: "",
            officialSources: getOfficialSourcesForArticle(staticMatch.slug, staticMatch.officialSources),
          });
        }
      } catch {
        if (staticMatch) {
          setArticle({
            slug: staticMatch.slug,
            title: staticMatch.title,
            excerpt: staticMatch.excerpt,
            category: normalizeBlogCategory(staticMatch.category),
            author: normalizeBlogAuthor(staticMatch.author),
            authorRole: staticMatch.authorRole,
            date: staticMatch.date,
            updatedAt: staticMatch.updatedAt,
            readTime: staticMatch.readTime,
            content: sanitizeLegacyBlogHtml(staticMatch.content),
            metaDescription: staticMatch.excerpt,
            coverImageUrl: "",
            publishedAt: staticMatch.updatedAt || "",
            createdAt: "",
            officialSources: getOfficialSourcesForArticle(staticMatch.slug, staticMatch.officialSources),
          });
        }
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, [slug, redirectSlug]);

  if (redirectSlug) {
    return <Navigate to={`/blog/${redirectSlug}`} replace />;
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-white text-slate-900 flex items-center justify-center font-sans">
        <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!article) {
    return <Navigate to="/blog" replace />;
  }

  const updatedLabel = formatFrenchLongDate(article.updatedAt);

  const extractFaqsFromHtml = (html: string) => {
    const faqs: { question: string; answer: string }[] = [];
    try {
      const headingRegex = /<(h[23])>([^<]*\?[^<]*)<\/\1>/gi;
      const matches = Array.from(html.matchAll(headingRegex));

      for (const match of matches) {
        const question = match[2].trim();
        const startIdx = match.index! + match[0].length;
        const remaining = html.slice(startIdx);
        const pMatch = remaining.match(/<p>([\s\S]*?)<\/p>/i);
        if (pMatch) {
          const answer = pMatch[1].replace(/<[^>]+>/g, "").trim();
          if (answer.length > 15) {
            faqs.push({ question, answer });
          }
        }
      }
    } catch {
      // Ignore parse errors
    }
    return faqs;
  };

  const extractedFaqs = extractFaqsFromHtml(article.content);

  const blogPostingSchema = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: article.title,
    description: article.metaDescription || article.excerpt,
    image: article.coverImageUrl || "https://bylz.fr/og-image.png",
    datePublished: article.publishedAt || article.updatedAt || "2026-07-15T10:00:00.000Z",
    dateModified: article.updatedAt || article.publishedAt || "2026-07-15T10:00:00.000Z",
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": `https://bylz.fr/blog/${article.slug}`,
    },
    author: {
      "@type": "Person",
      name: article.authorRole ? `${article.author} (${article.authorRole})` : article.author,
    },
    publisher: {
      "@type": "Organization",
      name: "Bylz",
      logo: {
        "@type": "ImageObject",
        url: "https://bylz.fr/og-image.png",
      },
    },
  };

  const faqSchema =
    extractedFaqs.length > 0
      ? {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: extractedFaqs.map((f) => ({
            "@type": "Question",
            name: f.question,
            acceptedAnswer: {
              "@type": "Answer",
              text: f.answer,
            },
          })),
        }
      : null;

  const schemas = faqSchema ? [blogPostingSchema, faqSchema] : [blogPostingSchema];

  return (
    <div className="min-h-screen bg-white text-slate-900 selection:bg-blue-600/20 selection:text-blue-900 font-sans">
      <SEO
        title={`${article.title} | Blog Bylz`}
        description={article.metaDescription || article.excerpt}
        canonical={`/blog/${article.slug}`}
        ogType="article"
        jsonLd={schemas}
      />

      <MarketingNavbar theme="light" />

      <main id="main-content" className="pt-32 pb-24">
        <article className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          {/* Back link */}
          <Link
            to="/blog"
            className="min-h-[44px] inline-flex items-center text-xs font-semibold text-slate-600 hover:text-blue-700 transition-colors"
          >
            <ArrowLeft className="w-4 h-4 mr-1" aria-hidden="true" /> Retour au blog
          </Link>

          {/* Article Header */}
          <div className="space-y-4 border-b border-slate-200 pb-8">
            <span className="px-3 py-1 rounded-full bg-blue-50 text-blue-800 border border-blue-200 text-xs font-bold">
              {article.category}
            </span>
            <h1 className="text-3xl sm:text-4xl font-black tracking-tight leading-tight text-slate-900">
              {article.title}
            </h1>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600 font-medium pt-2">
              <span className="flex items-center">
                <User className="w-3.5 h-3.5 mr-1 text-blue-700" aria-hidden="true" />
                <span>{article.author}</span>
                {article.authorRole && (
                  <span className="text-slate-500 ml-1">· {article.authorRole}</span>
                )}
              </span>
              <span className="flex items-center">
                <Calendar className="w-3.5 h-3.5 mr-1 text-slate-400" aria-hidden="true" />
                Publié le {article.date}
              </span>
              {updatedLabel && (
                <span className="flex items-center">
                  <RefreshCw className="w-3.5 h-3.5 mr-1 text-slate-400" aria-hidden="true" />
                  Mis à jour le {updatedLabel}
                </span>
              )}
              <span className="flex items-center">
                <Clock className="w-3.5 h-3.5 mr-1 text-slate-400" aria-hidden="true" />
                {article.readTime}
              </span>
            </div>
          </div>

          {/* Body Content */}
          <div
            className="prose prose-slate max-w-none text-sm leading-relaxed space-y-4 font-normal text-slate-800"
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(article.content) }}
          />

          {/* Sources officielles */}
          {article.officialSources.length > 0 && (
            <section
              aria-label="Sources officielles"
              className="mt-8 p-5 sm:p-6 rounded-2xl bg-slate-50 border border-slate-200 space-y-3"
            >
              <h2 className="text-sm font-extrabold text-slate-900 uppercase tracking-wider">
                Sources officielles
              </h2>
              <ul className="space-y-2 text-xs sm:text-sm">
                {article.officialSources.map((src) => (
                  <li key={src.url}>
                    <a
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-blue-700 hover:text-blue-900 font-semibold underline underline-offset-2"
                    >
                      <span>{src.label}</span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Embedded Configurator if article relates to invoice templates */}
          {(article.slug.includes("modele") ||
            article.title.toLowerCase().includes("modèle") ||
            article.category.toLowerCase().includes("facturation")) && (
            <div className="mt-12 pt-8 border-t border-slate-200 space-y-6">
              <div className="text-center space-y-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-bold uppercase tracking-wider">
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" /> Configurateur Express Embarqué
                </span>
                <h3 className="text-xl sm:text-2xl font-black text-slate-900">
                  Personnalisez et téléchargez votre modèle de facture avec mentions légales
                </h3>
                <p className="text-xs text-slate-600 max-w-lg mx-auto">
                  Modifiez vos coordonnées et téléchargez directement votre facture en PDF gratuit.
                </p>
              </div>
              <Suspense
                fallback={
                  <div className="p-8 text-center text-xs text-slate-500">
                    Chargement du configurateur…
                  </div>
                }
              >
                <InvoiceModelConfigurator
                  initialPreset={
                    article.slug.includes("artisan") || article.slug.includes("batiment")
                      ? "artisan_btp"
                      : article.slug.includes("commerce")
                      ? "commerce"
                      : article.slug.includes("freelance") || article.slug.includes("service")
                      ? "freelance_service"
                      : "auto_entrepreneur"
                  }
                  sourcePage={`/blog/${article.slug}`}
                />
              </Suspense>
            </div>
          )}

          {/* CTA Banner inside Article */}
          <div className="mt-12 bg-slate-50 border border-slate-200 rounded-2xl p-8 text-center space-y-4 shadow-sm">
            <div className="inline-flex items-center space-x-1.5 text-blue-800 text-xs font-bold">
              <Sparkles className="w-4 h-4 text-blue-700" aria-hidden="true" />
              <span>Mentions légales & URSSAF 2026</span>
            </div>
            <h3 className="text-xl font-bold text-slate-900">
              Prêt à automatiser la facturation de votre micro-entreprise ?
            </h3>
            <p className="text-xs text-slate-600 max-w-md mx-auto">
              Bylz simplifie vos factures PDF avec mentions légales obligatoires, la signature en ligne et le suivi URSSAF au quotidien.
            </p>
            <div>
              <Link
                to="/signup"
                className="inline-flex items-center space-x-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 px-6 py-3 min-h-[44px] rounded-full shadow-md transition-colors"
              >
                <span>Créer mon compte gratuit Bylz</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </article>
      </main>

      <MarketingFooter theme="light" />
    </div>
  );
}
