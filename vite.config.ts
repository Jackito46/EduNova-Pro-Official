import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Plugin Vite pour injecter l'empreinte unique du déploiement Render dans le Service Worker.
 * Cela garantit une modification byte-to-byte du fichier sw.js lors de chaque build Render,
 * forçant le navigateur à détecter et installer immédiatement la nouvelle version du SW.
 */
function renderServiceWorkerHashPlugin(deployHash: string, buildTimestamp: string) {
  return {
    name: 'render-sw-hash-injection',
    transformIndexHtml(html: string) {
      return html
        .replace(/%DEPLOY_HASH%/g, deployHash)
        .replace(/%BUILD_TIMESTAMP%/g, buildTimestamp);
    },
    closeBundle() {
      const distDir = path.resolve(__dirname, 'dist');
      const swDistPath = path.resolve(distDir, 'sw.js');
      if (fs.existsSync(swDistPath)) {
        const originalContent = fs.readFileSync(swDistPath, 'utf-8');
        const header = `/**\n * EduNova Pro - Render Service Worker Cache Buster\n * Deployment Hash: ${deployHash}\n * Build Timestamp: ${buildTimestamp}\n */\n`;
        if (!originalContent.includes('Deployment Hash:')) {
          fs.writeFileSync(swDistPath, header + originalContent, 'utf-8');
          console.log(`✨ [Render PWA] Hash unique injecté dans dist/sw.js : ${deployHash}`);
        }
      }

      // Pré-compression statique Brotli (.br) et Gzip (.gz) des assets textuels compilés (> 1 Ko)
      try {
        const compressibleExts = new Set(['.js', '.css', '.html', '.svg', '.json', '.webmanifest']);
        const walkCompress = (dir: string) => {
          if (!fs.existsSync(dir)) return;
          for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const fullPath = path.join(dir, entry.name);
            if (entry.isDirectory()) {
              walkCompress(fullPath);
            } else if (entry.isFile()) {
              const ext = path.extname(entry.name).toLowerCase();
              if (!compressibleExts.has(ext) || entry.name === 'sw.js') continue;
              const buf = fs.readFileSync(fullPath);
              if (buf.length < 1024) continue;
              const br = zlib.brotliCompressSync(buf, {
                params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 }
              });
              const gz = zlib.gzipSync(buf, { level: 7 });
              if (br.length < buf.length) fs.writeFileSync(`${fullPath}.br`, br);
              if (gz.length < buf.length) fs.writeFileSync(`${fullPath}.gz`, gz);
            }
          }
        };
        walkCompress(distDir);
      } catch (compErr) {
        console.warn('⚠️ [Vite Build] Pré-compression .br/.gz ignorée:', compErr);
      }

      // Synchronisation universelle des artefacts (dist -> build & .output/public) si activée
      if (process.env.SYNC_EXTRA_BUILD_DIRS === 'true') {
        try {
          const buildDir = path.resolve(__dirname, 'build');
          const outputPublicDir = path.resolve(__dirname, '.output', 'public');
          if (fs.existsSync(distDir)) {
            fs.cpSync(distDir, buildDir, { recursive: true });
            fs.mkdirSync(outputPublicDir, { recursive: true });
            fs.cpSync(distDir, outputPublicDir, { recursive: true });
            console.log('✅ [Vite Build] Artefacts synchronisés (avec .br/.gz) vers dist/, build/ et .output/public');
          }
        } catch (err) {
          console.warn('⚠️ [Vite Build] Notice synchronisation artefacts:', err);
        }
      }
    }
  };
}

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, process.cwd(), '');
    const buildTimestamp = new Date().toISOString();
    const renderGitCommit = process.env.RENDER_GIT_COMMIT || env.RENDER_GIT_COMMIT || '';
    const deployHash = renderGitCommit 
      ? `render-${renderGitCommit.substring(0, 10)}` 
      : `edunova-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
    const buildId = `edunova-${Date.now()}`;

    // Diagnostic d'environnement lors de la compilation
    console.log('\n====================================================');
    console.log(`🚀 [EduNova Build Diagnostic] Mode: ${mode}`);
    console.log(`⏱️  Timestamp de compilation: ${buildTimestamp}`);
    console.log(`🏷️  Empreinte de Build: ${buildId}`);
    console.log(`⚡ Hash Déploiement Render (SW): ${deployHash}`);
    console.log(`🌐 VITE_SUPABASE_URL: ${env.VITE_SUPABASE_URL ? `Détecté (${env.VITE_SUPABASE_URL})` : 'Utilisation du fallback configuré'}`);
    console.log(`🔑 VITE_SUPABASE_ANON_KEY: ${env.VITE_SUPABASE_ANON_KEY ? 'Détecté (Clé anonyme présente)' : 'Utilisation du fallback configuré'}`);
    console.log(`⚙️  Node Environment: ${process.env.NODE_ENV || mode}`);
    console.log('====================================================\n');
    
    return {
      define: {
        '__BUILD_TIMESTAMP__': JSON.stringify(buildTimestamp),
        '__BUILD_ID__': JSON.stringify(buildId),
        '__DEPLOY_HASH__': JSON.stringify(deployHash),
        '__RENDER_GIT_COMMIT__': JSON.stringify(renderGitCommit || 'Not on Render or local'),
        '__NODE_ENV__': JSON.stringify(process.env.NODE_ENV || mode),
      },
      server: {
        port: 3000,
        host: '0.0.0.0',
        hmr: false,
        allowedHosts: true,
        warmup: {
          clientFiles: ['./index.tsx', './App.tsx', './components/PublicLandingPage.tsx', './components/Login.tsx'],
        },
      },
      preview: {
        port: 3000,
        host: '0.0.0.0',
        allowedHosts: true,
      },
      build: {
        outDir: 'dist',
        emptyOutDir: true,
        chunkSizeWarningLimit: 2500,
        modulePreload: {
          resolveDependencies: (_filename, deps) =>
            deps.filter(
              (d) =>
                !d.includes('vendor-pdf') &&
                !d.includes('vendor-charts') &&
                !d.includes('vendor-xlsx') &&
                !d.includes('vendor-motion')
            )
        },
        rollupOptions: {
          output: {
            manualChunks(id) {
              if (id.includes('vite/preload-helper')) {
                return 'vite-preload';
              }
              if (id.includes('node_modules')) {
                if (id.includes('react/') || id.includes('react-dom/') || id.includes('react-router-dom')) {
                  return 'vendor-react';
                }
                if (id.includes('jspdf') || id.includes('html2canvas') || id.includes('jspdf-autotable')) {
                  return 'vendor-pdf';
                }
                if (id.includes('xlsx')) {
                  return 'vendor-xlsx';
                }
                if (id.includes('recharts') || id.includes('d3-') || id.includes('react-is')) {
                  return 'vendor-charts';
                }
                if (id.includes('@supabase')) {
                  return 'vendor-supabase';
                }
                if (id.includes('lucide-react')) {
                  return 'vendor-icons';
                }
                if (id.includes('framer-motion')) {
                  return 'vendor-motion';
                }
                if (id.includes('date-fns') || id.includes('clsx') || id.includes('tailwind-merge') || id.includes('sonner')) {
                  return 'vendor-ui';
                }
              }
            }
          }
        }
      },
      plugins: [
        react(), 
        tailwindcss(),
        renderServiceWorkerHashPlugin(deployHash, buildTimestamp),
        VitePWA({
          strategies: 'injectManifest',
          srcDir: 'src',
          filename: 'sw.js',
          registerType: 'autoUpdate',
          injectRegister: null, // Contrôlé explicitement dans index.tsx pour éviter tout conflit ou double enregistrement
          includeAssets: [
            'sw.js',
            'favicon.ico', 
            'favicon.png', 
            'logo.png',
            'apple-touch-icon.png',
            'pwa-72x72.png',
            'pwa-96x96.png',
            'pwa-128x128.png',
            'pwa-144x144.png',
            'pwa-152x152.png',
            'pwa-192x192.png', 
            'pwa-maskable-192x192.png',
            'pwa-256x256.png',
            'pwa-384x384.png',
            'pwa-512x512.png', 
            'pwa-maskable-512x512.png', 
            'screenshot-desktop.png', 
            'screenshot-mobile.png',
            'manifest.webmanifest',
            'manifest.json'
          ],
          manifest: {
            id: '/?source=pwa',
            name: 'EduNova Pro - Système de Gestion Scolaire',
            short_name: 'EduNova Pro',
            description: 'Système complet de Gestion Académique, Pédagogique et Financière pour Établissements Scolaires',
            theme_color: '#2563eb',
            background_color: '#f8fafc',
            display: 'standalone',
            display_override: ['window-controls-overlay', 'standalone', 'minimal-ui', 'browser'],
            start_url: '/',
            scope: '/',
            orientation: 'any',
            lang: 'fr',
            dir: 'ltr',
            categories: ['education', 'productivity', 'business', 'finance'],
            prefer_related_applications: false,
            iarc_rating_id: 'e84b072d-71b3-4d3e-86ae-31a8ec4e53b7',
            handle_links: 'preferred',
            launch_handler: {
              client_mode: ['navigate-existing', 'auto']
            },
            edge_side_panel: {
              preferred_width: 480
            },
            scope_extensions: [
              { origin: 'https://edunova-9fgv.onrender.com' },
              { origin: 'https://edunova.pro' }
            ],
            related_applications: [
              {
                platform: 'windows',
                id: 'EduNovaPro.GestionScolaire',
                url: 'https://edunova-9fgv.onrender.com'
              },
              {
                platform: 'play',
                id: 'edu.edunova.pro',
                url: 'https://edunova-9fgv.onrender.com'
              },
              {
                platform: 'webapp',
                id: 'edu.edunova.pro',
                url: 'https://edunova-9fgv.onrender.com/manifest.webmanifest'
              }
            ],
            file_handlers: [
              {
                action: '/#/',
                name: 'Documents & Relevés Scolaires',
                icons: [
                  {
                    src: '/pwa-192x192.png',
                    sizes: '192x192',
                    type: 'image/png'
                  }
                ],
                accept: {
                  'application/pdf': ['.pdf'],
                  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
                  'application/vnd.ms-excel': ['.xls'],
                  'text/csv': ['.csv'],
                  'application/json': ['.json']
                }
              }
            ],
            protocol_handlers: [
              {
                protocol: 'web+edunova',
                url: '/#/?action=%s'
              }
            ],
            share_target: {
              action: '/#/',
              method: 'GET',
              params: {
                title: 'title',
                text: 'text',
                url: 'url'
              }
            },
            shortcuts: [
              {
                name: "Nouvelle Inscription",
                short_name: "Inscription",
                description: "Inscrire un nouvel élève ou étudiant",
                url: "/#/eleves/ajouter",
                icons: [{ src: "/pwa-192x192.png", sizes: "192x192", type: "image/png", purpose: "any" }]
              },
              {
                name: "Économat & Versements",
                short_name: "Paiements",
                description: "Recevoir un paiement et imprimer un reçu",
                url: "/#/economat/paiement",
                icons: [{ src: "/pwa-192x192.png", sizes: "192x192", type: "image/png", purpose: "any" }]
              },
              {
                name: "Cahier de Présence",
                short_name: "Présence",
                description: "Faire l'appel et gérer les retards",
                url: "/#/vie-scolaire/presence",
                icons: [{ src: "/pwa-192x192.png", sizes: "192x192", type: "image/png", purpose: "any" }]
              }
            ],
            icons: [
              {
                src: '/pwa-512x512.png',
                sizes: '512x512',
                type: 'image/png',
                purpose: 'any'
              },
              {
                src: '/pwa-maskable-512x512.png',
                sizes: '512x512',
                type: 'image/png',
                purpose: 'maskable'
              },
              {
                src: '/pwa-384x384.png',
                sizes: '384x384',
                type: 'image/png',
                purpose: 'any'
              },
              {
                src: '/pwa-256x256.png',
                sizes: '256x256',
                type: 'image/png',
                purpose: 'any'
              },
              {
                src: '/pwa-192x192.png',
                sizes: '192x192',
                type: 'image/png',
                purpose: 'any'
              },
              {
                src: '/pwa-maskable-192x192.png',
                sizes: '192x192',
                type: 'image/png',
                purpose: 'maskable'
              },
              {
                src: '/pwa-152x152.png',
                sizes: '152x152',
                type: 'image/png',
                purpose: 'any'
              },
              {
                src: '/pwa-144x144.png',
                sizes: '144x144',
                type: 'image/png',
                purpose: 'any'
              },
              {
                src: '/pwa-128x128.png',
                sizes: '128x128',
                type: 'image/png',
                purpose: 'any'
              },
              {
                src: '/pwa-96x96.png',
                sizes: '96x96',
                type: 'image/png',
                purpose: 'any'
              },
              {
                src: '/pwa-72x72.png',
                sizes: '72x72',
                type: 'image/png',
                purpose: 'any'
              },
              {
                src: '/pwa-64x64.png',
                sizes: '64x64',
                type: 'image/png',
                purpose: 'any'
              },
              {
                src: '/pwa-48x48.png',
                sizes: '48x48',
                type: 'image/png',
                purpose: 'any'
              },
              {
                src: '/pwa-32x32.png',
                sizes: '32x32',
                type: 'image/png',
                purpose: 'any'
              },
              {
                src: '/pwa-16x16.png',
                sizes: '16x16',
                type: 'image/png',
                purpose: 'any'
              }
            ],
            screenshots: [
              {
                src: '/screenshot-desktop.png',
                sizes: '1280x720',
                type: 'image/png',
                form_factor: 'wide',
                label: 'Tableau de bord et Gestion Institutionnelle EduNova Pro'
              },
              {
                src: '/screenshot-mobile.png',
                sizes: '720x1280',
                type: 'image/png',
                form_factor: 'narrow',
                label: 'Application Mobile et Suivi Pédagogique EduNova'
              }
            ]
          },
          injectManifest: {
            maximumFileSizeToCacheInBytes: 3000000,
            globPatterns: ['**/*.{js,css,html,ico,svg,webp}', 'pwa-*.png', 'apple-touch-icon.png', 'favicon*.png', 'logo.png'],
            globIgnores: ['**/assets/aistudio/**', '**/optimized/**', '**/*.mp4', '**/*.br', '**/*.gz']
          },
          devOptions: {
            enabled: false,
            type: 'module'
          }
        })
      ],
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
          'react': path.resolve(__dirname, 'node_modules/react'),
          'react-dom': path.resolve(__dirname, 'node_modules/react-dom'),
          'react-router-dom': path.resolve(__dirname, 'node_modules/react-router-dom'),
        },
        dedupe: [
          'react',
          'react/jsx-runtime',
          'react/jsx-dev-runtime',
          'react-dom',
          'react-dom/client',
          'react-router-dom',
          'react-is',
          'framer-motion',
          'recharts',
          'lucide-react',
          'sonner'
        ],
      },
      optimizeDeps: {
        include: [
          'react',
          'react/jsx-runtime',
          'react/jsx-dev-runtime',
          'react-dom',
          'react-dom/client',
          'react-router-dom',
          'react-is',
          'framer-motion',
          'recharts',
          'lucide-react',
          'sonner',
          '@supabase/supabase-js',
          'clsx',
          'tailwind-merge',
          'date-fns',
          'date-fns/locale',
          'html2canvas',
          'jspdf',
          'jspdf-autotable',
          'qrcode',
          'react-markdown',
          'xlsx',
          'zod'
        ],
      }
    };
});
