import fs from "fs";
import path from "path";
import { createClient } from "@supabase/supabase-js";
import { SEO_METADATA } from "../src/lib/seoMeta.ts";
import { BLOG_SLUG_REDIRECTS } from "../src/lib/blogSlugs.ts";
import { BLOG_ARTICLES } from "../src/data/blogArticles.ts";
import { HOME_FAQS } from "../src/data/faqData.ts";
import {
  normalizeBlogAuthor,
  normalizeBlogCategory,
  getOfficialSourcesForArticle,
  formatFrenchLongDate,
  sanitizeLegacyBlogHtml,
} from "../src/lib/blogHelpers.ts";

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

const supabaseUrl = process.env.VITE_SUPABASE_URL || "https://placeholder.supabase.co";
const anonKey = process.env.VITE_SUPABASE_ANON_KEY || "";

const supabase = anonKey ? createClient(supabaseUrl, anonKey) : null;
const SITE_URL = "https://bylz.fr";
const DEFAULT_OG_IMAGE = "https://bylz.fr/og-image.png";

// Base static blog articles read from single source of truth
const STATIC_BLOG_ARTICLES = BLOG_ARTICLES.map(art => ({
  ...art,
  author: normalizeBlogAuthor(art.author),
  category: normalizeBlogCategory(art.category),
  content: sanitizeLegacyBlogHtml(art.content),
  date: art.date.includes("T") ? art.date : (art.updatedAt ? `${art.updatedAt}T10:00:00.000Z` : "2026-07-15T10:00:00.000Z"),
  updatedAt: art.updatedAt ? (art.updatedAt.includes("T") ? art.updatedAt : `${art.updatedAt}T10:00:00.000Z`) : "2026-07-15T10:00:00.000Z",
}));

function getSeo(p) {
  const key = p === "" ? "/" : (p.startsWith("/") ? p : `/${p}`);
  const m = SEO_METADATA[key] || {};
  return { title: m.title, description: m.description, ogType: m.ogType || "website", noindex: m.noindex };
}

// Static pages metadata and JSON-LD schemas with exact matching prices
const staticPages = [
  {
    path: "", // Home
    ...getSeo(""),
    jsonLd: [
      {
        "@context": "https://schema.org",
        "@type": "SoftwareApplication",
        "name": "Bylz",
        "applicationCategory": "BusinessApplication",
        "operatingSystem": "Web",
        "description": "Logiciel de facturation PDF et de gestion des cotisations URSSAF pour auto-entrepreneurs et micro-entreprises.",
        "offers": [
          { "@type": "Offer", "price": "0.00", "priceCurrency": "EUR", "name": "Starter", "availability": "https://schema.org/InStock", "url": "https://bylz.fr/tarifs" },
          { "@type": "Offer", "price": "8.90", "priceCurrency": "EUR", "name": "Solo", "availability": "https://schema.org/InStock", "url": "https://bylz.fr/tarifs" },
          { "@type": "Offer", "price": "12.90", "priceCurrency": "EUR", "name": "Pro", "availability": "https://schema.org/InStock", "url": "https://bylz.fr/tarifs" }
        ]
      },
      {
        "@context": "https://schema.org",
        "@type": "Organization",
        "name": "Bylz",
        "url": "https://bylz.fr",
        "logo": "https://bylz.fr/og-image.png"
      },
      {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": HOME_FAQS.map(item => ({
          "@type": "Question",
          "name": item.q,
          "acceptedAnswer": {
            "@type": "Answer",
            "text": item.a
          }
        }))
      }
    ]
  },
  {
    path: "tarifs",
    ...getSeo("tarifs"),
    jsonLd: [
      {
        "@context": "https://schema.org",
        "@type": "SoftwareApplication",
        "name": "Bylz Starter",
        "applicationCategory": "BusinessApplication",
        "operatingSystem": "Web",
        "description": "Plan gratuit de démarrage pour créer des factures PDF avec les mentions légales essentielles.",
        "offers": {
          "@type": "Offer",
          "price": "0.00",
          "priceCurrency": "EUR",
          "availability": "https://schema.org/InStock",
          "url": "https://bylz.fr/tarifs"
        }
      },
      {
        "@context": "https://schema.org",
        "@type": "SoftwareApplication",
        "name": "Bylz Solo",
        "applicationCategory": "BusinessApplication",
        "operatingSystem": "Web",
        "description": "Plan complet pour indépendant avec facturation illimitée et pilotage fiscal.",
        "offers": {
          "@type": "Offer",
          "price": "8.90",
          "priceCurrency": "EUR",
          "availability": "https://schema.org/InStock",
          "url": "https://bylz.fr/tarifs"
        }
      },
      {
        "@context": "https://schema.org",
        "@type": "SoftwareApplication",
        "name": "Bylz Pro",
        "applicationCategory": "BusinessApplication",
        "operatingSystem": "Web",
        "description": "Plan premium avec paiement en ligne Stripe Connect et support dédié.",
        "offers": {
          "@type": "Offer",
          "price": "12.90",
          "priceCurrency": "EUR",
          "availability": "https://schema.org/InStock",
          "url": "https://bylz.fr/tarifs"
        }
      }
    ]
  },
  {
    path: "fonctionnalites",
    ...getSeo("fonctionnalites"),
  },
  {
    path: "conformite",
    ...getSeo("conformite"),
  },
  {
    path: "outils/simulateur-urssaf",
    ...getSeo("outils/simulateur-urssaf"),
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "WebApplication",
      "name": "Simulateur Cotisations URSSAF 2026 | Bylz",
      "applicationCategory": "FinanceApplication",
      "operatingSystem": "Web",
      "offers": {
        "@type": "Offer",
        "price": "0.00",
        "priceCurrency": "EUR",
        "availability": "https://schema.org/InStock"
      }
    }
  },
  {
    path: "outils/simulateur-seuil-tva",
    ...getSeo("outils/simulateur-seuil-tva"),
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "WebApplication",
      "name": "Simulateur Seuil de Franchise de TVA 2026 | Bylz",
      "applicationCategory": "FinanceApplication",
      "operatingSystem": "Web",
      "offers": {
        "@type": "Offer",
        "price": "0.00",
        "priceCurrency": "EUR",
        "availability": "https://schema.org/InStock"
      }
    }
  },
  {
    path: "outils/modele-facture-gratuit",
    ...getSeo("outils/modele-facture-gratuit"),
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "WebApplication",
      "name": "Générateur de Modèle de Facture Gratuit | Bylz",
      "applicationCategory": "BusinessApplication",
      "operatingSystem": "Web",
      "offers": {
        "@type": "Offer",
        "price": "0.00",
        "priceCurrency": "EUR",
        "availability": "https://schema.org/InStock"
      }
    }
  },
  {
    path: "blog",
    ...getSeo("blog"),
  },
  {
    path: "contact",
    ...getSeo("contact"),
  },
  {
    path: "mentions-legales",
    ...getSeo("mentions-legales"),
  },
  {
    path: "cgu",
    ...getSeo("cgu"),
  },
  {
    path: "facturation-electronique",
    ...getSeo("facturation-electronique"),
    jsonLd: [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": "Facturation électronique auto-entrepreneur 2026 et 2027",
        "description": "Calendrier officiel, obligations B2B et démarches de facturation électronique pour auto-entrepreneurs en 2026 et 2027. Source : impots.gouv.fr.",
        "url": "https://bylz.fr/facturation-electronique"
      },
      {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
          {
            "@type": "Question",
            "name": "Dois-je changer de logiciel ?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "Non, vous n'avez pas obligatoirement besoin de changer de logiciel dès aujourd'hui. Jusqu'au 1er septembre 2027, vous pouvez continuer à émettre vos factures de vente au format PDF classique avec les mentions légales essentielles. Pour la réception de factures dès le 1er septembre 2026, vous devrez disposer d'une adresse de réception sur une plateforme agréée de votre choix."
            }
          },
          {
            "@type": "Question",
            "name": "Une facture PDF classique suffit-elle jusqu'en 2027 ?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "Oui. Pour les micro-entrepreneurs et les petites entreprises, l'obligation d'émission au format électronique structuré n'intervient qu'au 1er septembre 2027. Vos factures PDF actuelles restent valables jusqu'à cette date, à condition de comporter toutes les mentions légales essentielles (art. L441-9 et R123-237 du Code de commerce, art. 242 nonies A de l'annexe II au CGI)."
            }
          },
          {
            "@type": "Question",
            "name": "Qu'est-ce qu'une plateforme agréée ?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "Une plateforme agréée (PA, anciennement désignée plateforme de dématérialisation partenaire ou PDP) est un opérateur privé immatriculé par la Direction générale des Finances publiques (DGFiP). Elle assure l'émission, la transmission sécurisée et la réception des factures électroniques entre entreprises, ainsi que l'extraction des données fiscales transmises à l'administration."
            }
          },
          {
            "@type": "Question",
            "name": "Que risque-t-on sans facture électronique ?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "L'administration fiscale prévoit des pénalités financières par facture ou par transmission omise, plafonnées par année civile (montants à vérifier auprès de l'administration selon les textes d'application en vigueur). Une dispense d'amende est prévue pour la première infraction en cas de régularisation spontanée ou dans les 30 jours."
            }
          },
          {
            "@type": "Question",
            "name": "Mon client est un particulier, que faire ?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "Les ventes et prestations réalisées au profit de particuliers (B2C) ne relèvent pas de la facturation électronique inter-entreprises. Vous continuez à délivrer à votre client particulier une facture ou une note au format papier ou PDF. En revanche, les données globales de ces ventes devront être transmises périodiquement à l'administration fiscale dans le cadre du dispositif de e-reporting."
            }
          }
        ]
      }
    ]
  },
  {
    path: "essai",
    ...getSeo("essai"),
  },
  {
    path: "signup",
    ...getSeo("signup"),
  },
  {
    path: "confidentialite",
    ...getSeo("confidentialite"),
  }
];

function renderNavbar() {
  return `
    <header class="fixed top-0 left-0 right-0 z-50 bg-white/95 backdrop-blur-xl border-b border-slate-200 shadow-sm py-3.5">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between">
        <a href="/" class="flex items-center gap-2">
          <img src="/bylz-logo-navy.svg" alt="Bylz" class="h-8" />
        </a>
        <nav class="hidden md:flex items-center space-x-8 text-sm font-semibold text-slate-700">
          <a href="/fonctionnalites" class="hover:text-slate-950 transition-colors">Fonctionnalités</a>
          <a href="/conformite" class="hover:text-slate-950 transition-colors">Conformité & Sécurité</a>
          <a href="/facturation-electronique" class="hover:text-slate-950 transition-colors">Facturation 2026</a>
          <a href="/tarifs" class="hover:text-slate-950 transition-colors">Tarifs</a>
          <a href="/blog" class="hover:text-slate-950 transition-colors">Blog</a>
          <a href="/contact" class="hover:text-slate-950 transition-colors">Contact</a>
        </nav>
        <div class="flex items-center space-x-3">
          <a href="/login" class="text-sm font-semibold text-slate-700 hover:text-slate-950 px-3 py-2 transition-colors">Se connecter</a>
          <a href="/signup" class="bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold px-4 py-2 rounded-full shadow-md transition-all">Créer mon compte gratuit</a>
        </div>
      </div>
    </header>
  `;
}

function renderFooter() {
  const currentYear = new Date().getFullYear();
  return `
    <footer class="bg-slate-50 border-t border-slate-200 pt-16 pb-12 text-sm text-slate-700 mt-20">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div class="grid grid-cols-1 md:grid-cols-5 gap-10 pb-12 border-b border-slate-200">
          <div class="md:col-span-2 space-y-4">
            <img src="/bylz-logo-navy.svg" alt="Bylz" class="h-8" />
            <p class="text-xs text-slate-700 max-w-sm leading-relaxed font-normal">
              La solution intégrée de facturation PDF et de pilotage fiscal automatisé pour les indépendants et micro-entreprises en France.
            </p>
            <div class="flex items-center space-x-2 text-xs text-emerald-800 font-bold">
              <span>✓ Facturation électronique en préparation</span>
            </div>
          </div>
          <div class="space-y-3">
            <h4 class="font-bold text-slate-900 text-xs uppercase tracking-wider">Produit</h4>
            <ul class="space-y-2 text-xs font-medium">
              <li><a href="/fonctionnalites" class="text-slate-700 hover:text-blue-700 transition-colors">Fonctionnalités</a></li>
              <li><a href="/conformite" class="text-slate-700 hover:text-blue-700 transition-colors">Conformité & Sécurité</a></li>
              <li><a href="/facturation-electronique" class="text-blue-700 hover:text-blue-900 transition-colors font-bold">Facturation 2026</a></li>
              <li><a href="/tarifs" class="text-slate-700 hover:text-blue-700 transition-colors">Tarifs & Abonnements</a></li>
              <li><a href="/essai" class="text-blue-700 font-bold hover:underline">Mode Essai Gratuit</a></li>
            </ul>
          </div>
          <div class="space-y-3">
            <h4 class="font-bold text-slate-900 text-xs uppercase tracking-wider">Outils & Guides</h4>
            <ul class="space-y-2 text-xs font-medium">
              <li><a href="/outils/simulateur-urssaf" class="text-slate-700 hover:text-blue-700 transition-colors font-bold">Simulateur URSSAF 2026</a></li>
              <li><a href="/outils/simulateur-seuil-tva" class="text-slate-700 hover:text-blue-700 transition-colors font-bold">Calculateur Seuil TVA</a></li>
              <li><a href="/outils/modele-facture-gratuit" class="text-slate-700 hover:text-blue-700 transition-colors font-bold text-emerald-800">Modèle Facture Gratuit</a></li>
              <li><a href="/blog" class="text-slate-700 hover:text-blue-700 transition-colors">Blog & Guides Fiscaux</a></li>
            </ul>
          </div>
          <div class="space-y-3">
            <h4 class="font-bold text-slate-900 text-xs uppercase tracking-wider">Informations</h4>
            <ul class="space-y-2 text-xs font-medium">
              <li><a href="/contact" class="text-slate-700 hover:text-blue-700 transition-colors">Contact & Support</a></li>
              <li><a href="/mentions-legales" class="text-slate-700 hover:text-blue-700 transition-colors">Mentions Légales</a></li>
              <li><a href="/cgu" class="text-slate-700 hover:text-blue-700 transition-colors">Conditions Générales (CGU)</a></li>
              <li><a href="/confidentialite" class="text-slate-700 hover:text-blue-700 transition-colors">Politique de Confidentialité</a></li>
            </ul>
          </div>
        </div>
        <div class="pt-8 text-center text-xs text-slate-500">
          © ${currentYear} ARABACI HOLDING. Tous droits réservés. Base de données hébergée en Europe.
        </div>
      </div>
    </footer>
  `;
}

function renderPageBody(routePath, meta, articles) {
  const navbar = renderNavbar();
  const footer = renderFooter();

  let mainContent = "";

  if (routePath === "essai") {
    mainContent = `
      <section class="text-center max-w-3xl mx-auto space-y-4 pt-8 pb-12">
        <div class="inline-flex items-center space-x-2 px-3.5 py-1 rounded-full bg-blue-50 text-blue-700 text-xs font-bold border border-blue-200">
          <span>Démo Interactive Sans Inscription</span>
        </div>
        <h1 class="text-3xl sm:text-5xl font-black tracking-tight text-slate-900">
          Démo interactive Bylz : testez en direct
        </h1>
        <p class="text-base sm:text-lg text-slate-700">
          Testez l'éditeur de factures en direct : choisissez un client, ajoutez une prestation et visualisez l'aperçu PDF immédiatement.
        </p>
        <div class="flex flex-col sm:flex-row items-center justify-center gap-4 pt-4">
          <a href="/signup" class="w-full sm:w-auto px-8 py-3.5 rounded-full bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm shadow-lg transition-all text-center">
            Créer mon compte gratuit
          </a>
        </div>
      </section>
    `;
  } else if (routePath === "signup") {
    mainContent = `
      <section class="text-center max-w-xl mx-auto space-y-6 pt-12 pb-16">
        <h1 class="text-3xl sm:text-4xl font-black tracking-tight text-slate-900">
          Créez votre espace Bylz
        </h1>
        <p class="text-base text-slate-700">
          Gratuit pour toujours avec devis, factures et clients illimités, sans carte bancaire requise.
        </p>
        <div class="pt-4 flex flex-col items-center gap-4">
          <a href="/signup" class="w-full sm:w-auto px-8 py-3.5 rounded-full bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm shadow-lg transition-all text-center">
            Créer mon compte gratuit
          </a>
          <a href="/login" class="text-sm font-semibold text-blue-700 hover:underline">
            Déjà un compte ? Se connecter
          </a>
        </div>
      </section>
    `;
  } else if (routePath === "") {
    // 1. Home Page
    mainContent = `
      <section class="text-center max-w-4xl mx-auto space-y-6 pt-8 pb-16">
        <h1 class="text-4xl sm:text-6xl font-black tracking-tight text-slate-900 leading-tight">
          Toute votre micro-entreprise au même endroit, même si vous venez de vous lancer.
        </h1>
        <p class="text-lg sm:text-xl text-slate-700 max-w-2xl mx-auto leading-relaxed">
          Devis, factures, clients, catalogue, relances, suivi URSSAF et TVA : Bylz suit tout pour vous, avec un assistant IA qui vous aide au quotidien.
        </p>
        <div class="flex flex-col sm:flex-row items-center justify-center gap-4 pt-4">
          <a href="/signup" class="w-full sm:w-auto px-8 py-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold text-base shadow-sm transition-all text-center">
            Créer mon compte gratuit
          </a>
          <a href="/essai" class="w-full sm:w-auto px-8 py-4 rounded-xl border border-slate-300 hover:bg-slate-100 text-slate-900 font-bold text-base transition-all text-center">
            Voir Bylz en 30 secondes
          </a>
        </div>
        <p class="text-xs text-slate-700 font-semibold">
          Starter gratuit illimité · Sans carte bancaire · Sans engagement
        </p>
      </section>

      <section class="space-y-6 pb-16">
        <h2 class="text-2xl font-extrabold text-slate-900 text-center">Tout ce que fait Bylz</h2>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
          <a href="/fonctionnalites#devis-factures" class="bg-slate-50 border border-slate-200 rounded-2xl p-6 space-y-2">
            <h3 class="text-lg font-bold text-slate-900">Devis et factures</h3>
            <p class="text-sm text-slate-700">Créez vos devis, transformez-les en factures ou avoirs en 1 clic et téléchargez vos PDF.</p>
          </a>
          <a href="/fonctionnalites#clients" class="bg-slate-50 border border-slate-200 rounded-2xl p-6 space-y-2">
            <h3 class="text-lg font-bold text-slate-900">Clients</h3>
            <p class="text-sm text-slate-700">Enregistrez vos clients particuliers et entreprises avec recherche automatique par SIRET.</p>
          </a>
          <a href="/fonctionnalites#catalogue" class="bg-slate-50 border border-slate-200 rounded-2xl p-6 space-y-2">
            <h3 class="text-lg font-bold text-slate-900">Catalogue</h3>
            <p class="text-sm text-slate-700">Sauvegardez vos prestations et produits avec leurs tarifs HT pour facturer plus vite.</p>
          </a>
          <a href="/fonctionnalites#suivi" class="bg-slate-50 border border-slate-200 rounded-2xl p-6 space-y-2">
            <h3 class="text-lg font-bold text-slate-900">Suivi commercial</h3>
            <p class="text-sm text-slate-700">Suivez l'état de chaque devis et facture (brouillon, en attente, en retard, payée).</p>
          </a>
          <a href="/fonctionnalites#declarations" class="bg-slate-50 border border-slate-200 rounded-2xl p-6 space-y-2">
            <h3 class="text-lg font-bold text-slate-900">Déclarations et TVA</h3>
            <p class="text-sm text-slate-700">Consultez l'estimation de vos cotisations URSSAF, la jauge TVA et votre livre des recettes.</p>
          </a>
          <a href="/fonctionnalites#relances" class="bg-slate-50 border border-slate-200 rounded-2xl p-6 space-y-2">
            <h3 class="text-lg font-bold text-slate-900">Relances d'impayés</h3>
            <p class="text-sm text-slate-700">Envoyez des rappels manuels ou activez des relances automatiques par e-mail selon vos délais.</p>
          </a>
          <a href="/fonctionnalites#assistant-ia" class="bg-blue-50 border border-blue-200 rounded-2xl p-6 space-y-2 md:col-span-3">
            <h3 class="text-lg font-bold text-slate-900">Assistant IA (Web dès Starter, WhatsApp en Pro)</h3>
            <p class="text-sm text-slate-700">Préparez vos brouillons et consultez votre chiffre d'affaires depuis l'app web (10 demandes/mois en Starter) ou sur WhatsApp (offre Pro).</p>
          </a>
        </div>
      </section>

      <section class="space-y-4 pb-16 max-w-3xl mx-auto">
        <h2 class="text-2xl font-extrabold text-slate-900 text-center">Questions fréquentes</h2>
        ${HOME_FAQS.map(f => `<div class="bg-white border border-slate-200 rounded-xl p-5 space-y-2"><h3 class="font-bold text-slate-900">${f.q}</h3><p class="text-sm text-slate-700">${f.a}</p></div>`).join("\n")}
      </section>
    `;
  } else if (routePath === "tarifs") {
    // 2. Tarifs Page
    mainContent = `
      <section class="text-center max-w-3xl mx-auto space-y-4 pt-8 pb-12">
        <div class="inline-flex items-center space-x-2 px-3.5 py-1 rounded-full bg-blue-50 text-blue-700 text-xs font-bold border border-blue-200">
          <span>Tarifs Simples & Sans Engagement</span>
        </div>
        <h1 class="text-3xl sm:text-5xl font-black tracking-tight text-slate-900">
          Des tarifs simples, sans engagement
        </h1>
        <p class="text-base sm:text-lg text-slate-700">
          Démarrez gratuitement avec le plan Starter ou libérez tout le potentiel de votre entreprise avec 14 jours d'essai offerts.
        </p>
      </section>

      <section class="grid grid-cols-1 md:grid-cols-3 gap-8 pb-20">
        <div class="bg-white border border-slate-200 rounded-2xl p-8 flex flex-col justify-between space-y-6">
          <div class="space-y-4">
            <h2 class="text-xl font-bold text-slate-900">Starter</h2>
            <p class="text-3xl font-black text-slate-900">0 € <span class="text-sm font-normal text-slate-700">/ toujours gratuit</span></p>
            <p class="text-xs text-slate-700">L'essentiel illimité pour facturer et suivre vos seuils micro-entreprise gratuitement.</p>
            <ul class="space-y-3 text-sm text-slate-800 pt-4 border-t border-slate-200">
              <li>✓ Devis, factures, avoirs et clients illimités</li>
              <li>✓ Catalogue, recherche SIRET, signature en ligne et PDF</li>
              <li>✓ Livre des recettes + export CSV, estimation URSSAF et jauge TVA</li>
              <li>✓ Relance manuelle en 1 clic</li>
              <li>✓ Assistant IA web (10 demandes/mois) · Sans carte bancaire</li>
            </ul>
          </div>
          <a href="/signup" class="w-full py-3 rounded-full border border-slate-200 hover:bg-slate-100 text-slate-900 font-bold text-sm text-center transition-all">
            Commencer gratuitement
          </a>
        </div>

        <div class="bg-white border-2 border-blue-600 rounded-2xl p-8 flex flex-col justify-between space-y-6 relative shadow-xl shadow-[#6e7cf0]/10">
          <span class="absolute -top-3 right-6 bg-blue-600 text-white text-[11px] font-black uppercase px-3 py-0.5 rounded-full">Le Plus Populaire</span>
          <div class="space-y-4">
            <h2 class="text-xl font-bold text-slate-900">Solo</h2>
            <p class="text-3xl font-black text-blue-700">50 € <span class="text-sm font-normal text-slate-700">/ an (ou 8,90 €/mois)</span></p>
            <p class="text-xs text-slate-700">Automatisez vos relances et importez votre historique en quelques clics.</p>
            <ul class="space-y-3 text-sm text-slate-800 pt-4 border-t border-slate-200">
              <li>✓ Tout le plan gratuit Starter en illimité</li>
              <li>✓ Relances automatiques d'impayés (J+7, J+14, J+30)</li>
              <li>✓ Importation d'anciennes factures PDF</li>
              <li>✓ Assistant IA web (50 demandes/mois)</li>
              <li>✓ Réponse par e-mail sous 24 h ouvrées</li>
            </ul>
          </div>
          <a href="/signup?plan=solo&billing=annual" class="w-full py-3 rounded-full bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm text-center shadow-lg transition-all">
            Essayer Solo 14 jours
          </a>
        </div>

        <div class="bg-white border border-slate-200 rounded-2xl p-8 flex flex-col justify-between space-y-6">
          <div class="space-y-4">
            <h2 class="text-xl font-bold text-slate-900">Pro</h2>
            <p class="text-3xl font-black text-slate-900">80 € <span class="text-sm font-normal text-slate-700">/ an (ou 12,90 €/mois)</span></p>
            <p class="text-xs text-slate-700">Assistant IA illimité web et WhatsApp, multi-entreprises et paiement par carte.</p>
            <ul class="space-y-3 text-sm text-slate-800 pt-4 border-t border-slate-200">
              <li>✓ Tout le plan Solo inclus</li>
              <li>✓ Assistant IA web illimité + Assistant sur WhatsApp (texte et vocal)</li>
              <li>✓ Paiement en ligne par carte Stripe Connect</li>
              <li>✓ Gestion multi-entreprises (plusieurs SIRET)</li>
              <li>✓ Réponse par e-mail sous 24 h ouvrées</li>
            </ul>
          </div>
          <a href="/signup?plan=pro&billing=annual" class="w-full py-3 rounded-full border border-slate-200 hover:bg-slate-100 text-slate-900 font-bold text-sm text-center transition-all">
            Essayer Pro 14 jours
          </a>
        </div>
      </section>
    `;
  } else if (routePath === "fonctionnalites") {
    // 3. Fonctionnalités Page
    mainContent = `
      <section class="text-center max-w-3xl mx-auto space-y-4 pt-8 pb-12">
        <h1 class="text-3xl sm:text-5xl font-black tracking-tight text-slate-900">
          Tous les modules de Bylz pour gérer votre micro-entreprise
        </h1>
        <p class="text-base sm:text-lg text-slate-700">
          De l'édition de devis et factures au suivi des paiements, aux déclarations URSSAF estimées et à l'assistant IA, chaque module est conçu pour travailler avec les autres sans ressaisie.
        </p>
      </section>

      <section class="space-y-6 pb-20">
        <div id="devis-factures" class="bg-white border border-slate-200 rounded-2xl p-8 space-y-3">
          <h2 class="text-xl font-bold text-slate-900">Devis et factures PDF</h2>
          <p class="text-sm text-slate-700 leading-relaxed">Créez des devis et factures avec mentions légales essentielles pré-remplies et numérotation séquentielle sans rupture, puis transformez un devis en facture en 1 clic.</p>
          <div class="flex gap-3 pt-2"><a href="/essai?tab=invoice" class="font-bold text-blue-700">Essayer dans la démo</a><a href="/signup" class="font-bold text-slate-800">Créer mon compte</a></div>
        </div>
        <div id="clients" class="bg-white border border-slate-200 rounded-2xl p-8 space-y-3">
          <h2 class="text-xl font-bold text-slate-900">Clients et recherche SIRET</h2>
          <p class="text-sm text-slate-700 leading-relaxed">Répertoire B2B et B2C avec complétion automatique par numéro SIRET et historique du chiffre d'affaires facturé par client.</p>
          <div class="flex gap-3 pt-2"><a href="/essai?tab=clients" class="font-bold text-blue-700">Essayer dans la démo</a><a href="/signup" class="font-bold text-slate-800">Créer mon compte</a></div>
        </div>
        <div id="catalogue" class="bg-white border border-slate-200 rounded-2xl p-8 space-y-3">
          <h2 class="text-xl font-bold text-slate-900">Catalogue de prestations et produits</h2>
          <p class="text-sm text-slate-700 leading-relaxed">Enregistrez vos prestations de services et vos produits avec tarifs HT pour les insérer en un clic dans vos devis et factures.</p>
          <div class="flex gap-3 pt-2"><a href="/essai?tab=catalog" class="font-bold text-blue-700">Essayer dans la démo</a><a href="/signup" class="font-bold text-slate-800">Créer mon compte</a></div>
        </div>
        <div id="suivi" class="bg-white border border-slate-200 rounded-2xl p-8 space-y-3">
          <h2 class="text-xl font-bold text-slate-900">Suivi des devis, factures et paiements</h2>
          <p class="text-sm text-slate-700 leading-relaxed">Suivez les statuts (brouillon, en attente, en retard, partiellement payée, payée), enregistrez vos règlements et partagez un lien de consultation sécurisé.</p>
          <div class="flex gap-3 pt-2"><a href="/essai?tab=dashboard" class="font-bold text-blue-700">Essayer dans la démo</a><a href="/signup" class="font-bold text-slate-800">Créer mon compte</a></div>
        </div>
        <div id="declarations" class="bg-white border border-slate-200 rounded-2xl p-8 space-y-3">
          <h2 class="text-xl font-bold text-slate-900">Déclarations : cotisations estimées, seuil de TVA et livre des recettes</h2>
          <p class="text-sm text-slate-700 leading-relaxed">Estimation indicative de vos cotisations sociales URSSAF (BNC et BIC), jauge de seuil de franchise de TVA (37 500 € / 85 000 €) et livre des recettes exportable en CSV, inclus dans tous les plans.</p>
          <div class="flex gap-3 pt-2"><a href="/essai?tab=dashboard" class="font-bold text-blue-700">Essayer dans la démo</a><a href="/signup" class="font-bold text-slate-800">Créer mon compte</a></div>
        </div>
        <div id="relances" class="bg-white border border-slate-200 rounded-2xl p-8 space-y-3">
          <h2 class="text-xl font-bold text-slate-900">Relances manuelles et automatiques des impayés</h2>
          <p class="text-sm text-slate-700 leading-relaxed">Envoyez un rappel par e-mail en un clic (inclus dès Starter) ou configurez des relances automatiques programmées J+7, J+14, J+30 avec les offres Solo et Pro.</p>
          <div class="flex gap-3 pt-2"><a href="/essai" class="font-bold text-blue-700">Essayer dans la démo</a><a href="/signup?plan=solo" class="font-bold text-slate-800">Créer mon compte</a></div>
        </div>
        <div id="assistant-ia" class="bg-[#011142] text-white border border-blue-800 rounded-2xl p-8 space-y-3">
          <h2 class="text-xl font-bold text-white">Assistant IA Bylz Copilot (Web dès Starter · WhatsApp en Pro)</h2>
          <p class="text-sm text-slate-200 leading-relaxed">Inclus dans l'application web dès Starter (10 demandes/mois), élargi en Solo (50 demandes/mois) et illimité en Pro avec accès sur WhatsApp (texte et vocal).</p>
          <div class="flex gap-3 pt-2"><a href="/signup" class="font-bold text-white">Créer mon compte gratuit</a><a href="/signup?plan=pro&billing=annual" class="font-bold text-emerald-300">Essayer le Plan Pro 14 jours</a></div>
        </div>
        <div id="et-aussi" class="bg-white border border-slate-200 rounded-2xl p-8 space-y-3">
          <h2 class="text-xl font-bold text-slate-900">Et aussi</h2>
          <p class="text-sm text-slate-700 leading-relaxed">Importation de factures PDF historiques (Solo et Pro), paiement en ligne par carte (Stripe Connect, offre Pro), avoirs et signature en ligne des devis (tous plans) et simulateurs gratuits URSSAF et TVA.</p>
        </div>
      </section>
    `;
  } else if (routePath === "conformite") {
    // 4. Conformité & Sécurité Page
    mainContent = `
      <section class="text-center max-w-3xl mx-auto space-y-4 pt-8 pb-12">
        <h1 class="text-3xl sm:text-5xl font-black tracking-tight text-slate-900">
          Conformité Fiscale 2026 & Sécurité des Données
        </h1>
        <p class="text-base sm:text-lg text-slate-700">
          Bylz est conçu dès le premier jour pour répondre aux exigences strictes de la réforme française de facturation électronique.
        </p>
      </section>

      <section class="max-w-4xl mx-auto space-y-8 pb-20">
        <div class="bg-white border border-slate-200 rounded-2xl p-8 space-y-4">
          <h2 class="text-xl font-bold text-slate-900">Facturation électronique en préparation</h2>
          <p class="text-sm text-slate-700 leading-relaxed">Bylz intègre les mentions légales obligatoires sur vos documents PDF et prépare activement l'intégration du standard Factur-X pour les échanges inter-entreprises.</p>
        </div>
        <div class="bg-white border border-slate-200 rounded-2xl p-8 space-y-4">
          <h2 class="text-xl font-bold text-slate-900">Livre chronologique des recettes</h2>
          <p class="text-sm text-slate-700 leading-relaxed">Numérotation séquentielle continue sans rupture et données légales figées dans le document à l'émission pour le suivi de votre livre des recettes.</p>
        </div>
        <div class="bg-white border border-slate-200 rounded-2xl p-8 space-y-4">
          <h2 class="text-xl font-bold text-slate-900">Paiement par carte sécurisé via Stripe</h2>
          <p class="text-sm text-slate-700 leading-relaxed">Les encaissements par carte bancaire sont directement traités par Stripe Connect (certifié PCI-DSS Level 1) avec protocole 3D-Secure 2.0.</p>
        </div>
        <div class="bg-white border border-slate-200 rounded-2xl p-8 space-y-4">
          <h2 class="text-xl font-bold text-slate-900">Base de données hébergée en Europe & Respect du RGPD</h2>
          <p class="text-sm text-slate-700 leading-relaxed">Vos données d'entreprise et factures sont stockées sur une base de données PostgreSQL gérée par Supabase en Europe, avec sauvegardes régulières et chiffrement complet.</p>
        </div>
      </section>
    `;
  } else if (routePath === "blog") {
    // 5. Blog Listing
    const articleCards = articles.map(art => `
      <article class="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-4 flex flex-col justify-between hover:border-[#6e7cf0]/50 transition-all">
        <div class="space-y-3">
          <div class="flex items-center gap-2 text-xs text-slate-700">
            <span class="px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 font-bold">${normalizeBlogCategory(art.category)}</span>
            <span>•</span>
            <span>${art.readTime || "5 min de lecture"}</span>
          </div>
          <h2 class="text-xl font-bold text-slate-900 leading-snug hover:text-blue-700 transition-colors">
            <a href="/blog/${art.slug}">${art.title}</a>
          </h2>
          <p class="text-sm text-slate-700 leading-relaxed line-clamp-3">${art.excerpt}</p>
        </div>
        <a href="/blog/${art.slug}" class="text-sm font-bold text-blue-700 hover:underline inline-flex items-center gap-1 pt-2 min-h-[44px]">
          Lire l'article complet →
        </a>
      </article>
    `).join("");

    mainContent = `
      <section class="text-center max-w-3xl mx-auto space-y-4 pt-8 pb-12">
        <h1 class="text-3xl sm:text-5xl font-black tracking-tight text-slate-900">
          Le Blog de Bylz : Conseils Fiscaux & Facturation
        </h1>
        <p class="text-base sm:text-lg text-slate-700">
          Retrouvez nos guides d'experts pour optimiser vos cotisations, maîtriser la réforme 2026 et gérer sereinement votre micro-entreprise.
        </p>
      </section>

      <section class="grid grid-cols-1 md:grid-cols-2 gap-8 pb-20">
        ${articleCards}
      </section>
    `;
  } else if (routePath.startsWith("blog/")) {
    // 6. Individual Blog Article
    const slug = routePath.replace("blog/", "");
    const art = articles.find(a => a.slug === slug) || {
      title: meta.title.replace(" | Blog Bylz", ""),
      excerpt: meta.description,
      content: `<p>${meta.description}</p>`,
      author: "L'équipe Bylz",
      category: "Fiscalité & Gestion",
      readTime: "5 min de lecture",
      date: "2026-07-15T10:00:00.000Z",
      updatedAt: "2026-07-15T10:00:00.000Z",
    };

    const authorName = normalizeBlogAuthor(art.author);
    const categoryLabel = normalizeBlogCategory(art.category);
    const publishedLabel = formatFrenchLongDate(art.date);
    const updatedLabel = formatFrenchLongDate(art.updatedAt || art.date);
    const officialSources = getOfficialSourcesForArticle(slug, art.officialSources);
    const safeContent = sanitizeLegacyBlogHtml(art.content);

    mainContent = `
      <article class="max-w-3xl mx-auto space-y-8 pt-8 pb-20">
        <header class="space-y-4 border-b border-slate-200 pb-8">
          <a href="/blog" class="text-xs font-bold text-blue-700 hover:underline inline-flex items-center gap-1">← Retour aux articles</a>
          <div>
            <span class="px-3 py-1 rounded-full bg-blue-50 text-blue-700 text-xs font-bold">${categoryLabel}</span>
          </div>
          <h1 class="text-3xl sm:text-5xl font-black tracking-tight text-slate-900 leading-tight">
            ${art.title}
          </h1>
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-700">
            <span>Par <strong class="text-slate-900">${authorName}</strong>${art.authorRole ? ` (${art.authorRole})` : ""}</span>
            <span>•</span>
            <span>${art.readTime || "5 min"}</span>
            ${publishedLabel ? `<span>•</span><span>Publié le ${publishedLabel}</span>` : ""}
            ${updatedLabel ? `<span>•</span><span>Mis à jour le ${updatedLabel}</span>` : ""}
          </div>
        </header>

        <div class="prose prose-slate max-w-none text-slate-700 leading-relaxed space-y-6 text-base [&>h2]:text-2xl [&>h2]:font-bold [&>h2]:text-slate-900 [&>h3]:text-xl [&>h3]:font-bold [&>h3]:text-slate-900 [&>ul]:list-disc [&>ul]:pl-5 [&>p]:leading-relaxed [&>strong]:text-slate-900">
          ${safeContent}
        </div>

        ${officialSources.length > 0 ? `
        <section class="bg-slate-50 border border-slate-200 rounded-2xl p-6 space-y-3">
          <h2 class="text-base font-bold text-slate-900">Sources officielles</h2>
          <ul class="space-y-2 text-sm text-slate-700 list-disc pl-5">
            ${officialSources.map(src => `<li><a href="${src.url}" target="_blank" rel="noopener noreferrer" class="text-blue-700 underline">${src.label}</a></li>`).join("")}
          </ul>
        </section>` : ""}

        <div class="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4 mt-12">
          <h2 class="text-2xl font-bold text-slate-900">Mettez vos factures aux normes 2026 dès aujourd'hui</h2>
          <p class="text-sm text-slate-700 max-w-lg mx-auto">Créez vos devis et factures PDF en 30 secondes et pilotez vos cotisations URSSAF sans stress.</p>
          <a href="/essai" class="inline-block px-8 py-3.5 rounded-full bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm shadow-lg transition-all">
            Créer mon compte gratuit (sans carte bancaire)
          </a>
        </div>
      </article>
    `;
  } else if (routePath === "facturation-electronique") {
    mainContent = `
      <section class="text-center max-w-3xl mx-auto space-y-6 pt-8 pb-12">
        <div class="inline-flex items-center space-x-2 px-3.5 py-1 rounded-full bg-blue-50 text-blue-700 text-xs font-bold border border-blue-200">
          <span>Source : impots.gouv.fr</span>
        </div>
        <h1 class="text-3xl sm:text-5xl font-black tracking-tight text-slate-900 leading-tight">
          Facturation électronique 2026 et 2027 : ce que doivent faire les auto-entrepreneurs
        </h1>
        <p class="text-base sm:text-lg text-slate-700 leading-relaxed">
          Calendrier officiel, champ d'application légal et démarches concrètes pour les micro-entrepreneurs et indépendants en France.
        </p>
      </section>

      <section class="max-w-4xl mx-auto space-y-8 pb-12">
        <h2 class="text-xl sm:text-2xl font-bold text-slate-900">L'essentiel de la réforme en 3 points</h2>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div class="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
            <div class="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center font-bold">1</div>
            <h3 class="text-base font-bold text-slate-900">1er septembre 2026 : Réception obligatoire</h3>
            <p class="text-xs text-slate-700 leading-relaxed">Toutes les entreprises assujetties à la TVA, y compris les micro-entreprises, ont l'obligation de pouvoir recevoir des factures au format électronique.</p>
          </div>
          <div class="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
            <div class="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center font-bold">2</div>
            <h3 class="text-base font-bold text-slate-900">1er septembre 2027 : Émission pour micro-entreprises</h3>
            <p class="text-xs text-slate-700 leading-relaxed">L'obligation d'émettre des factures électroniques s'appliquera aux PME et micro-entrepreneurs à compter du 1er septembre 2027.</p>
          </div>
          <div class="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
            <div class="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center font-bold">3</div>
            <h3 class="text-base font-bold text-slate-900">Plateforme Agréée obligatoire</h3>
            <p class="text-xs text-slate-700 leading-relaxed">À terme, les factures électroniques B2B ne s'échangeront plus par simple e-mail : la réception est obligatoire dès le 1er septembre 2026 pour toutes les entreprises, et l'émission au 1er septembre 2027 pour les micro-entreprises via une Plateforme Agréée (PA).</p>
          </div>
        </div>
        <p class="text-xs text-slate-700">Source officielle : impots.gouv.fr (https://www.impots.gouv.fr/professionnel/je-passe-la-facturation-electronique)</p>
      </section>

      <section class="max-w-4xl mx-auto space-y-4 pb-12">
        <h2 class="text-xl sm:text-2xl font-bold text-slate-900">Suis-je concerné ?</h2>
        <div class="bg-white border border-slate-200 rounded-2xl p-8 space-y-4">
          <p class="text-sm text-slate-900 font-medium">Oui, si vous vendez ou fournissez des prestations de services à d'autres professionnels en France.</p>
          <p class="text-xs sm:text-sm text-slate-700 leading-relaxed">Même si vous êtes au régime de la franchise en base de TVA (article 293 B du Code général des impôts) et que vous ne facturez pas de TVA, vous restez fiscalement qualifié d'assujetti à la TVA au sens de l'article 256 A du CGI. L'obligation concerne toutes les opérations B2B domestiques.</p>
        </div>
      </section>

      <section class="max-w-4xl mx-auto space-y-6 pb-12">
        <h2 class="text-xl sm:text-2xl font-bold text-slate-900">Qu'est-ce qui change concrètement ?</h2>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div class="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
            <h3 class="text-base font-bold text-slate-900">Les 3 formats autorisés</h3>
            <p class="text-xs text-slate-700 leading-relaxed">Factur-X (format hybride PDF et XML structuré), UBL et UN/CEFACT CII.</p>
          </div>
          <div class="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
            <h3 class="text-base font-bold text-slate-900">Le rôle de la Plateforme Agréée</h3>
            <p class="text-xs text-slate-700 leading-relaxed">Acheminement sécurisé des factures et transmission automatique des données fiscales exigées à la DGFiP.</p>
          </div>
          <div class="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
            <h3 class="text-base font-bold text-slate-900">Le e-reporting</h3>
            <p class="text-xs text-slate-700 leading-relaxed">Transmission des données de ventes pour les clients particuliers (B2C) et les opérations internationales (art. 290 du CGI).</p>
          </div>
        </div>
      </section>

      <section class="max-w-4xl mx-auto space-y-6 pb-12">
        <h2 class="text-xl sm:text-2xl font-bold text-slate-900">Où en est Bylz ?</h2>
        <div class="bg-white border border-slate-200 rounded-2xl p-8 space-y-4">
          <div class="p-4 rounded-xl bg-blue-50 border border-blue-300 space-y-3">
            <p class="text-sm font-semibold text-slate-900 leading-relaxed">Bylz produit aujourd'hui des factures PDF avec les mentions légales obligatoires 2026. La génération du format Factur-X et le raccordement à une plateforme agréée sont en préparation.</p>
            <p class="text-xs text-slate-700 leading-relaxed pt-1 border-t border-slate-200">Bylz ne propose pas encore la réception de factures électroniques. Pour recevoir des factures dès le 1er septembre 2026, vous devez disposer d'une adresse de réception sur une plateforme agréée de votre choix.</p>
          </div>
          <p class="text-xs sm:text-sm text-slate-700 leading-relaxed">Bylz intègre dès aujourd'hui les mentions légales essentielles (taux de pénalités de retard, indemnité de 40 €, mention EI, date de vente ou de prestation), le livre chronologique des recettes avec export CSV, le calcul des cotisations URSSAF (plans Solo et Pro) et le suivi des seuils de TVA (plans Solo et Pro).</p>
        </div>
      </section>

      <section class="max-w-4xl mx-auto space-y-6 pb-12">
        <h2 class="text-xl sm:text-2xl font-bold text-slate-900">Foire aux questions</h2>
        <div class="space-y-4">
          <div class="bg-white border border-slate-200 rounded-2xl p-6 space-y-2">
            <h3 class="text-base font-bold text-slate-900">Dois-je changer de logiciel ?</h3>
            <p class="text-xs sm:text-sm text-slate-700 leading-relaxed">Non, vous n'avez pas obligatoirement besoin de changer de logiciel dès aujourd'hui. Jusqu'au 1er septembre 2027, vous pouvez continuer à émettre vos factures de vente au format PDF classique avec les mentions légales essentielles. Pour la réception de factures dès le 1er septembre 2026, vous devrez disposer d'une adresse de réception sur une plateforme agréée de votre choix.</p>
          </div>
          <div class="bg-white border border-slate-200 rounded-2xl p-6 space-y-2">
            <h3 class="text-base font-bold text-slate-900">Une facture PDF classique suffit-elle jusqu'en 2027 ?</h3>
            <p class="text-xs sm:text-sm text-slate-700 leading-relaxed">Oui. Pour les micro-entrepreneurs et les petites entreprises, l'obligation d'émission au format électronique structuré n'intervient qu'au 1er septembre 2027. Vos factures PDF actuelles restent valables jusqu'à cette date, à condition de comporter toutes les mentions légales essentielles (art. L441-9 et R123-237 du Code de commerce, art. 242 nonies A de l'annexe II au CGI).</p>
          </div>
          <div class="bg-white border border-slate-200 rounded-2xl p-6 space-y-2">
            <h3 class="text-base font-bold text-slate-900">Qu'est-ce qu'une plateforme agréée ?</h3>
            <p class="text-xs sm:text-sm text-slate-700 leading-relaxed">Une plateforme agréée (PA, anciennement désignée plateforme de dématérialisation partenaire ou PDP) est un opérateur privé immatriculé par la Direction générale des Finances publiques (DGFiP). Elle assure l'émission, la transmission sécurisée et la réception des factures électroniques entre entreprises, ainsi que l'extraction des données fiscales transmises à l'administration.</p>
          </div>
          <div class="bg-white border border-slate-200 rounded-2xl p-6 space-y-2">
            <h3 class="text-base font-bold text-slate-900">Que risque-t-on sans facture électronique ?</h3>
            <p class="text-xs sm:text-sm text-slate-700 leading-relaxed">L'administration fiscale prévoit des pénalités financières par facture ou par transmission omise, plafonnées par année civile (montants à vérifier auprès de l'administration selon les textes d'application en vigueur). Une dispense d'amende est prévue pour la première infraction en cas de régularisation spontanée ou dans les 30 jours.</p>
          </div>
          <div class="bg-white border border-slate-200 rounded-2xl p-6 space-y-2">
            <h3 class="text-base font-bold text-slate-900">Mon client est un particulier, que faire ?</h3>
            <p class="text-xs sm:text-sm text-slate-700 leading-relaxed">Les ventes et prestations réalisées au profit de particuliers (B2C) ne relèvent pas de la facturation électronique inter-entreprises. Vous continuez à délivrer à votre client particulier une facture ou une note au format papier ou PDF. En revanche, les données globales de ces ventes devront être transmises périodiquement à l'administration fiscale dans le cadre du dispositif de e-reporting.</p>
          </div>
        </div>
      </section>

      <section class="text-center max-w-xl mx-auto space-y-6 pb-20">
        <h2 class="text-2xl font-bold text-slate-900">Prêt à tester Bylz ?</h2>
        <a href="/signup?plan=starter" class="inline-block px-8 py-4 rounded-full bg-blue-600 hover:bg-blue-700 text-white font-bold text-base shadow-xl shadow-[#6e7cf0]/25 transition-all">
          Essayer gratuitement
        </a>
      </section>
    `;
  } else if (routePath === "mentions-legales") {
    mainContent = `
      <section class="max-w-4xl mx-auto space-y-8 pt-8 pb-20">
        <header class="space-y-4">
          <h1 class="text-3xl sm:text-5xl font-black tracking-tight text-slate-900">
            Mentions Légales
          </h1>
          <p class="text-base sm:text-lg text-slate-700">
            Conformément aux dispositions des articles 6-III et 19 de la Loi n° 2004-575 du 21 juin 2004 pour la Confiance dans l'Économie Numérique (LCEN).
          </p>
        </header>
        <div class="space-y-6 text-sm text-slate-700 leading-relaxed">
          <div class="bg-white border border-slate-200 rounded-2xl p-8 space-y-4">
            <h2 class="text-xl font-bold text-slate-900">1. Éditeur de la plateforme</h2>
            <p>Le site internet et service en ligne Bylz.fr est édité par :</p>
            <ul class="list-disc pl-5 space-y-1">
              <li><strong>Dénomination sociale :</strong> ARABACI HOLDING (SASU, capital 1 000 €)</li>
              <li><strong>Directeur de la publication :</strong> Irfan Arabaci, représentant légal</li>
              <li><strong>SIREN / RCS :</strong> 908 662 950 RCS Bordeaux • SIRET : 908 662 950 00017</li>
              <li><strong>Siège social :</strong> 21 B rue Général de Castelnau, 33700 Mérignac, France</li>
              <li><strong>Numéro de TVA :</strong> FR93908662950</li>
              <li><strong>Email de contact :</strong> contact@bylz.fr</li>
            </ul>
          </div>
          <div class="bg-white border border-slate-200 rounded-2xl p-8 space-y-4">
            <h2 class="text-xl font-bold text-slate-900">2. Hébergement de la plateforme</h2>
            <div class="space-y-3">
              <div class="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <p class="font-bold text-slate-900">Hébergement Applicatif & Interface Web :</p>
                <p><strong>Netlify, Inc.</strong> : 512 2nd Street, Suite 200, San Francisco, CA 94107, États-Unis.</p>
                <p class="text-xs text-slate-700">Infrastructure Edge CDN mondiale avec points de présence en Union Européenne.</p>
              </div>
              <div class="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <p class="font-bold text-slate-900">Base de données, Stockage & API :</p>
                <p><strong>Supabase Inc. / Amazon Web Services (AWS)</strong> : Datacenter situé dans l'Union Européenne (Région Europe).</p>
                <p class="text-xs text-slate-700">Hébergement chiffré TLS 1.3, sauvegardes quotidiennes et conformité totale RGPD.</p>
              </div>
            </div>
          </div>
        </div>
      </section>
    `;
  } else if (routePath === "cgu") {
    mainContent = `
      <section class="max-w-4xl mx-auto space-y-8 pt-8 pb-20">
        <header class="space-y-4">
          <h1 class="text-3xl sm:text-5xl font-black tracking-tight text-slate-900">
            Conditions Générales d'Utilisation (CGU)
          </h1>
          <p class="text-xs text-slate-500">Dernière mise à jour : 21 août 2026</p>
        </header>
        <div class="space-y-6 text-sm text-slate-700 leading-relaxed">
          <div class="bg-white border border-slate-200 rounded-2xl p-8 space-y-4">
            <h2 class="text-xl font-bold text-slate-900">1. Objet du service & Prestataire</h2>
            <p>Le service en ligne Bylz.fr est édité et fourni par la société <strong>ARABACI HOLDING</strong>, SASU au capital de 1 000 €, immatriculée au RCS de Bordeaux sous le numéro 908 662 950 (SIRET 908 662 950 00017), siège social : 21 B rue Général de Castelnau, 33700 Mérignac.</p>
            <p>Bylz fournit une plateforme SaaS d'édition de factures PDF avec mentions légales obligatoires, de devis, d'aide au calcul indicatif des cotisations sociales et de suivi des seuils de franchise en base de TVA pour les indépendants et micro-entrepreneurs.</p>
          </div>
          <div class="bg-white border border-slate-200 rounded-2xl p-8 space-y-4">
            <h2 class="text-xl font-bold text-slate-900">2. Accès et inscription</h2>
            <p>L'accès aux offres Starter (Gratuit), Solo et Pro nécessite la création d'un compte utilisateur. L'utilisateur s'engage à fournir des informations réelles, exactes et légales (numéro SIRET, identité) lors de son inscription.</p>
          </div>
          <div class="bg-white border border-slate-200 rounded-2xl p-8 space-y-4">
            <h2 class="text-xl font-bold text-slate-900">3. Rapprochement Bancaire (DSP2)</h2>
            <p>L'accès aux fonctionnalités de synchronisation et de rapprochement bancaire automatique repose sur l'intégration d'Enable Banking, partenaire d'agrégation d'informations sur les comptes (AIS) agréé conformément à la réglementation européenne DSP2.</p>
          </div>
          <div class="bg-white border border-slate-200 rounded-2xl p-8 space-y-4">
            <h2 class="text-xl font-bold text-slate-900">4. Assistant IA & Messagerie Instantanée</h2>
            <p>Bylz met à disposition un assistant IA accessible via WhatsApp permettant d'exécuter des actions à la demande de l'utilisateur. L'assistant opère strictement sous le contrôle et les droits d'accès du compte de l'utilisateur.</p>
          </div>
          <div class="bg-white border border-slate-200 rounded-2xl p-8 space-y-4">
            <h2 class="text-xl font-bold text-slate-900">5. Abonnements & Résiliation</h2>
            <p>Les abonnements payants sont souscrits sans engagement de durée. L'utilisateur peut interrompre ou modifier son abonnement à tout moment sans aucun frais depuis son espace de gestion Stripe Customer Portal ou depuis les paramètres de son compte.</p>
          </div>
          <div class="bg-white border border-slate-200 rounded-2xl p-8 space-y-4">
            <h2 class="text-xl font-bold text-slate-900">6. Essai gratuit de 14 jours</h2>
            <p>Une période d'essai gratuit de quatorze (14) jours est proposée lors de la première souscription à un forfait payant (Solo ou Pro). Cette offre d'essai est strictement réservée aux nouveaux abonnés et n'est éligible qu'une seule fois par utilisateur (compte et identifiant de paiement uniques).</p>
            <p>Lors de la souscription, les coordonnées de carte bancaire sont renseignées de façon sécurisée via l'infrastructure de paiement Stripe. Aucun montant (0,00 €) n'est débité au moment de la souscription.</p>
            <p>À l'issue des 14 jours d'essai, le premier prélèvement correspondant au montant du forfait sélectionné intervient automatiquement à J+14, sauf si l'utilisateur résilie son abonnement avant l'échéance des 14 jours depuis ses paramètres de compte. La résiliation pendant la période d'essai interrompt immédiatement l'abonnement sans aucun frais ni débit.</p>
          </div>
        </div>
      </section>
    `;
  } else {
    // 7. Generic pages (outils, contact, mentions légales)
    mainContent = `
      <section class="max-w-4xl mx-auto space-y-8 pt-8 pb-20">
        <header class="space-y-4">
          <h1 class="text-3xl sm:text-5xl font-black tracking-tight text-slate-900">
            ${meta.title.split(" | ")[0].split(" : ")[0].split(" : ")[0]}
          </h1>
          <p class="text-base sm:text-lg text-slate-700">
            ${meta.description}
          </p>
        </header>
        <div class="bg-white border border-slate-200 rounded-2xl p-8 space-y-6 text-sm text-slate-700 leading-relaxed">
          <p>Bylz est la plateforme tout-en-un de facturation PDF et de pilotage fiscal conçue spécifiquement pour les auto-entrepreneurs et micro-entreprises françaises.</p>
          <div class="pt-4">
            <a href="/essai" class="px-6 py-3 rounded-full bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm shadow-md transition-all inline-block">
              Découvrir Bylz Gratuitement
            </a>
          </div>
        </div>
      </section>
    `;
  }

  return `
    <div data-theme="light" class="public-site min-h-screen bg-white text-slate-900 font-sans pt-20">
      ${navbar}
      <main class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        ${mainContent}
      </main>
      ${footer}
    </div>
  `;
}

async function prerender() {
  console.log("Starting SEO prerendering...");

  const isStrictSupabase = process.env.STRICT_SUPABASE_BUILD === 'true' || process.env.STRICT_SUPABASE_BUILD === true;

  if (isStrictSupabase && (!anonKey || !supabaseUrl || supabaseUrl.includes("placeholder"))) {
    console.error("FATAL [prerender]: STRICT_SUPABASE_BUILD=true mais les variables VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY sont obligatoires.");
    process.exit(1);
  }

  const distDir = path.join(process.cwd(), "dist");
  const templatePath = path.join(distDir, "index.html");

  if (!fs.existsSync(templatePath)) {
    console.error("Error: dist/index.html not found! Run 'vite build' first.");
    process.exit(1);
  }

  const rawHtml = fs.readFileSync(templatePath, "utf8");
  // Always normalize templateHtml so <div id="root"> is cleanly empty
  const templateHtml = rawHtml.replace(/<div id="root">[\s\S]*?<\/div>/i, '<div id="root"></div>');

  // 1. Create a pristine app.html shell for all private SPA routes (/dashboard, /invoices, /settings, etc.)
  // This guarantees that ANY internal route will NEVER flash the landing page!
  const appShellPath = path.join(distDir, "app.html");
  let appHtml = templateHtml;
  appHtml = appHtml.replace('style="background-color: #ffffff; color: #0f172a;"', 'style="background-color: #0a0e1a; color: #ffffff;"');
  appHtml = appHtml.replace('<meta name="theme-color" content="#ffffff" />', '<meta name="theme-color" content="#0a0e1a" />');
  appHtml = appHtml.replace(/<meta\s+name="robots"\s+content=".*?"\s*\/?>/gi, '<meta name="robots" content="noindex, follow" />');
  fs.writeFileSync(appShellPath, appHtml, "utf8");
  console.log("Created pristine SPA app shell: dist/app.html");

  // 2. Aggregate all blog articles (Remote DB first, static fallback copy second)
  const allArticlesMap = new Map();

  if (supabase) {
    try {
      const fetchPromise = supabase
        .from("blog_posts")
        .select("slug, title, excerpt, content, cover_image_url, author, published_at, updated_at, category, read_time, meta_description")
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
          allArticlesMap.set(canonicalSlug, {
            slug: canonicalSlug,
            title: p.title,
            excerpt: p.excerpt || p.meta_description || "Article sur le blog de Bylz.",
            metaDescription: p.meta_description || p.excerpt,
            content: sanitizeLegacyBlogHtml(p.content || ""),
            author: normalizeBlogAuthor(p.author),
            category: normalizeBlogCategory(p.category),
            readTime: p.read_time || "5 min de lecture",
            date: p.published_at || new Date().toISOString(),
            updatedAt: p.updated_at || p.published_at || new Date().toISOString(),
            coverImageUrl: p.cover_image_url || DEFAULT_OG_IMAGE,
          });
        }
      } else if (isStrictSupabase) {
        console.error("FATAL [prerender]: STRICT_SUPABASE_BUILD=true mais la table blog_posts n'a renvoyé aucun article publié.");
        process.exit(1);
      } else {
        console.warn("AVERTISSEMENT [prerender]: La table blog_posts n'a renvoyé aucun article publié. Repli sur src/data/blogArticles.ts.");
      }
    } catch (err) {
      if (isStrictSupabase) {
        console.error("FATAL [prerender]: STRICT_SUPABASE_BUILD=true mais la requête sur la table blog_posts a échoué :", err.message);
        process.exit(1);
      }
      console.warn("AVERTISSEMENT [prerender]: Impossible de joindre la base distante (" + (process.env.CONTEXT || 'local') + "). Repli sur src/data/blogArticles.ts :", err.message);
    }
  } else {
    console.warn("AVERTISSEMENT [prerender]: Supabase non configuré en contexte (" + (process.env.CONTEXT || 'local') + "). Repli sur la copie statique src/data/blogArticles.ts.");
  }

  // Fallback to static articles for any article not found in remote DB
  for (const art of STATIC_BLOG_ARTICLES) {
    if (!allArticlesMap.has(art.slug)) {
      allArticlesMap.set(art.slug, art);
    }
  }

  const allArticles = Array.from(allArticlesMap.values());

  // Helper to generate a pre-rendered HTML file with route-specific SEO tags and tailored body
  const generateFile = (routePath, meta) => {
    let html = templateHtml;

    // Clean up all existing dynamic head tags to ensure completely fresh, unique injection
    html = html.replace(/<title>.*?<\/title>/gi, "");
    html = html.replace(/<meta\s+name="description"\s+content=".*?"\s*\/?>/gi, "");
    html = html.replace(/<link\s+rel="canonical"\s+href=".*?"\s*\/?>/gi, "");
    html = html.replace(/<meta\s+property="og:.*?"\s+content=".*?"\s*\/?>/gi, "");
    html = html.replace(/<meta\s+name="twitter:.*?"\s+content=".*?"\s*\/?>/gi, "");
    html = html.replace(/<meta\s+name="robots"\s+content=".*?"\s*\/?>/gi, "");
    html = html.replace(/<script\s+type="application\/ld\+json">.*?<\/script>/gis, "");

    const url = routePath === "" ? `${SITE_URL}/` : `${SITE_URL}/${routePath}`;
    const title = meta.title;
    const description = meta.description;
    const ogImage = meta.ogImage || DEFAULT_OG_IMAGE;
    const ogType = meta.ogType || "website";
    const robotsDirective = meta.noindex ? "noindex, follow" : "index, follow, max-image-preview:large";

    // Build the SEO tags
    let seoTags = `
    <title>${title}</title>
    <meta name="description" content="${description}" />
    <link rel="canonical" href="${url}" />
    <meta name="robots" content="${robotsDirective}" />
    <meta property="og:type" content="${ogType}" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${description}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:image" content="${ogImage}" />
    <meta property="og:site_name" content="Bylz" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${title}" />
    <meta name="twitter:description" content="${description}" />
    <meta name="twitter:image" content="${ogImage}" />`;

    // Add JSON-LD if present
    if (meta.jsonLd) {
      seoTags += `\n    <script type="application/ld+json">\n      ${JSON.stringify(meta.jsonLd, null, 2)}\n    </script>`;
    }

    // Inject SEO tags into head
    html = html.replace("</head>", `${seoTags}\n  </head>`);

    // Démo /essai alignée sur le thème clair standard (pas de forçage fond sombre)

    const bodyContent = renderPageBody(routePath, meta, allArticles);
    if (bodyContent) {
      html = html.replace(/<div id="root">[\s\S]*?<\/div>/i, `<div id="root">${bodyContent}</div>`);
    }

    // Target path in dist/
    const targetDir = path.join(distDir, routePath);
    if (routePath !== "") {
      fs.mkdirSync(targetDir, { recursive: true });
    }
    const targetFile = routePath === "" ? templatePath : path.join(targetDir, "index.html");

    fs.writeFileSync(targetFile, html, "utf8");

    if (routePath !== "") {
      const cleanHtmlFile = path.join(distDir, `${routePath}.html`);
      fs.mkdirSync(path.dirname(cleanHtmlFile), { recursive: true });
      fs.writeFileSync(cleanHtmlFile, html, "utf8");
    }

    console.log(`Prerendered: /${routePath}`);
  };

  // 3. Process static pages
  for (const page of staticPages) {
    generateFile(page.path, page);
  }

  // 4. Generate each blog article page
  for (const [slug, post] of allArticlesMap.entries()) {
    const blogPath = `blog/${slug}`;
    const excerpt = post.metaDescription || post.excerpt || "Découvrez notre article sur le blog de Bylz.";
    const schema = {
      "@context": "https://schema.org",
      "@type": "BlogPosting",
      "headline": post.title,
      "description": excerpt,
      "image": post.coverImageUrl || DEFAULT_OG_IMAGE,
      "datePublished": post.date || new Date().toISOString(),
      "dateModified": post.updatedAt || post.date || new Date().toISOString(),
      "mainEntityOfPage": {
        "@type": "WebPage",
        "@id": `${SITE_URL}/blog/${slug}`
      },
      "author": {
        "@type": normalizeBlogAuthor(post.author) === "L'équipe Bylz" ? "Organization" : "Person",
        "name": normalizeBlogAuthor(post.author)
      },
      "publisher": {
        "@type": "Organization",
        "name": "Bylz",
        "logo": {
          "@type": "ImageObject",
          "url": DEFAULT_OG_IMAGE
        }
      }
    };

    generateFile(blogPath, {
      title: `${post.title} | Blog Bylz`,
      description: excerpt,
      ogType: "article",
      ogImage: post.coverImageUrl || DEFAULT_OG_IMAGE,
      jsonLd: schema,
    });
  }

  console.log("SEO Prerendering completed successfully!");
}

prerender();
