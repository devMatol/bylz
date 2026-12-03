import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { PLANS_DATA } from './src/lib/plansData';

function jsonLdPlugin(): Plugin {
  return {
    name: 'vite-plugin-jsonld',
    transformIndexHtml(html) {
      const validUntil = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const jsonLd = {
        "@context": "https://schema.org",
        "@type": "SoftwareApplication",
        "name": "Bylz",
        "applicationCategory": "BusinessApplication",
        "operatingSystem": "Web",
        "description": "Logiciel de facturation et de gestion des cotisations URSSAF pour auto-entrepreneurs et micro-entreprises.",
        "offers": [
          {
            "@type": "Offer",
            "name": PLANS_DATA.starter.name,
            "price": PLANS_DATA.starter.pricing.monthlyPrice.toFixed(2),
            "priceCurrency": "EUR",
            "availability": "https://schema.org/InStock",
            "priceValidUntil": validUntil,
            "url": "https://bylz.fr/tarifs"
          },
          {
            "@type": "Offer",
            "name": PLANS_DATA.solo.name,
            "price": PLANS_DATA.solo.pricing.monthlyPrice.toFixed(2),
            "priceCurrency": "EUR",
            "availability": "https://schema.org/InStock",
            "priceValidUntil": validUntil,
            "url": "https://bylz.fr/tarifs"
          },
          {
            "@type": "Offer",
            "name": PLANS_DATA.pro.name,
            "price": PLANS_DATA.pro.pricing.monthlyPrice.toFixed(2),
            "priceCurrency": "EUR",
            "availability": "https://schema.org/InStock",
            "priceValidUntil": validUntil,
            "url": "https://bylz.fr/tarifs"
          }
        ]
      };
      const jsonLdTag = `<script type="application/ld+json">\n${JSON.stringify(jsonLd, null, 2)}\n    </script>`;
      return html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, jsonLdTag);
    },
  };
}

function prerenderPlugin(): Plugin {
  return {
    name: 'vite-plugin-prerender',
    apply: 'build',
    closeBundle() {
      console.log('⚡ [vite-prerender] Running generate_sitemap and prerender...');
      try {
        execSync('npx tsx scripts/generate_sitemap.js', { stdio: 'inherit' });
        execSync('npx tsx scripts/prerender.js', { stdio: 'inherit' });
        console.log('✅ [vite-prerender] Prerendering finished successfully!');
      } catch (err) {
        console.error('❌ [vite-prerender] Prerender failed:', err);
      }
    },
  };
}

function previewRedirectsPlugin(): Plugin {
  return {
    name: 'vite-plugin-preview-redirects',
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url || '/', 'http://localhost');
        const pathname = url.pathname;
        const search = url.search;

        // 1. Redirections 301 des adresses mortes avec conservation de la query string
        if (pathname === '/facture/entrepreneur') {
          res.writeHead(301, { Location: '/' + search });
          return res.end();
        }
        if (pathname === '/facture/electronique') {
          res.writeHead(301, { Location: '/facturation-electronique' + search });
          return res.end();
        }
        if (pathname === '/facture/logiciel' || pathname === '/facture/artisan') {
          res.writeHead(301, { Location: '/' + search });
          return res.end();
        }
        if (pathname === '/cgv') {
          res.writeHead(301, { Location: '/cgu' + search });
          return res.end();
        }

        // Assets et ressources statiques
        if (pathname.startsWith('/assets/') || pathname.startsWith('/@') || pathname.includes('.')) {
          return next();
        }

        const distDir = path.resolve(__dirname, 'dist');
        const cleanPath = pathname.replace(/^\/+|\/+$/g, '');
        const directFile = path.join(distDir, cleanPath, 'index.html');
        const htmlFile = path.join(distDir, `${cleanPath}.html`);

        // Routes pré-rendues existantes
        if (cleanPath === '' || fs.existsSync(directFile) || fs.existsSync(htmlFile)) {
          return next();
        }

        // Routes SPA dynamiques et protégées
        const spaRoutes = [
          'dashboard', 'quotes', 'invoices', 'assistant', 'bank',
          'reminders', 'clients', 'catalog', 'livre-recettes', 'urssaf',
          'settings', 'login', 'signup', 'forgot-password', 'reset-password',
          'onboarding', 'admin', 'v', 'essai'
        ];
        const rootSegment = cleanPath.split('/')[0];
        if (spaRoutes.includes(rootSegment)) {
          const appHtmlPath = path.join(distDir, 'app.html');
          if (fs.existsSync(appHtmlPath)) {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            return res.end(fs.readFileSync(appHtmlPath, 'utf8'));
          }
          return next();
        }

        // Adresses inconnues : vraie réponse 404
        const notFoundPath = path.join(distDir, '404.html');
        if (fs.existsSync(notFoundPath)) {
          res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
          return res.end(fs.readFileSync(notFoundPath, 'utf8'));
        }

        next();
      });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), jsonLdPlugin(), prerenderPlugin(), previewRedirectsPlugin()],
  resolve: {
    alias: {
      'pdf-lib': fileURLToPath(new URL('node_modules/pdf-lib/es/index.js', import.meta.url)),
    },
  },
  optimizeDeps: {
    exclude: ['lucide-react'],
    include: ['pdf-lib'],
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom', 'react-router-dom', 'react-helmet-async'],
          supabase: ['@supabase/supabase-js'],
          'pdf-lib': ['pdf-lib'],
        },
      },
    },
  },
});
