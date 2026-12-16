import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { visualizer } from 'rollup-plugin-visualizer';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * Serves /api/* from the same Vite dev server, so `npm run dev` runs the whole app (UI + API) on one origin.
 * With DATABASE_URL set it talks to that database; without it, it uses an in-memory Postgres and a demo login.
 */
const devApi = (env: Record<string, string>): Plugin => ({
  name: 'familyflow-dev-api',
  apply: 'serve',
  configureServer(server) {
    for (const [k, v] of Object.entries(env)) if (process.env[k] === undefined) process.env[k] = v;
    const memory = !process.env.DATABASE_URL;
    if (memory) {
      process.env.SESSION_SECRET ??= 'dev-only-secret-change-me-dev-only-secret';
      process.env.FAMILY_USERS ??= JSON.stringify([{ username: 'demo', name: 'Demo Parent', role: 'Admin', password: 'demo-password' }]);
      server.config.logger.info('\n  FamilyFlow dev API: no DATABASE_URL, using an in-memory database. Sign in as demo / demo-password\n');
    }
    // Re-attach on every request: editing a server file reloads its modules, which would otherwise drop the in-memory database.
    let memoryDb: import('./api/_lib/db').Db | null = null;
    const attachDb = async () => {
      if (!memory) return;
      const { setDb } = (await server.ssrLoadModule('/api/_lib/db.ts')) as typeof import('./api/_lib/db');
      const { createMemoryDb } = (await server.ssrLoadModule('/scripts/dev-memory-db.ts')) as typeof import('./scripts/dev-memory-db');
      memoryDb ??= await createMemoryDb();
      setDb(memoryDb);
    };

    server.middlewares.use(async (req: IncomingMessage & Record<string, any>, res: ServerResponse & Record<string, any>, next) => {
      if (!req.url?.startsWith('/api/')) return next();
      try {
        await attachDb();
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        const raw = Buffer.concat(chunks).toString('utf8');
        req.body = raw && String(req.headers['content-type']).includes('json') ? JSON.parse(raw) : undefined;
        // Vercel-style response helpers
        res.status = (code: number) => {
          res.statusCode = code;
          return res;
        };
        res.json = (body: unknown) => {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(body));
          return res;
        };
        res.send = (body: unknown) => {
          res.end(body);
          return res;
        };
        const mod = (await server.ssrLoadModule('/api/index.ts')) as { default: (req: unknown, res: unknown) => Promise<void> };
        await mod.default(req, res);
      } catch (e) {
        server.config.logger.error(String(e));
        res.statusCode = 500;
        res.end(JSON.stringify({ error: 'Dev API error' }));
      }
    });
  },
});

/**
 * Adds <link rel="preload"> for the two fonts every screen needs (Inter's Latin subset and Kantumruy Pro's Khmer subset), so the
 * browser fetches them in parallel with the scripts instead of after the stylesheet has been parsed. The file names carry a
 * content hash, so they are looked up in the finished bundle.
 */
const preloadFonts = (): Plugin => ({
  name: 'familyflow-preload-fonts',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(_html, ctx) {
      const names = Object.keys(ctx.bundle ?? {}).filter((n) => /(inter-latin-wght-normal|kantumruy-pro-khmer-wght-normal)-.*\.woff2$/.test(n));
      return names.map((name) => ({
        tag: 'link',
        attrs: { rel: 'preload', as: 'font', type: 'font/woff2', crossorigin: '', href: `/${name}` },
        injectTo: 'head-prepend' as const,
      }));
    },
  },
});

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    server: { port: 3000, host: '0.0.0.0' },
    plugins: [
      react(),
      preloadFonts(),
      devApi(env),
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        registerType: 'autoUpdate',
        injectRegister: 'auto',
        devOptions: { enabled: false },
        injectManifest: {
          rollupFormat: 'iife',
          globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
          // The optional English fonts are cached the first time they are used (see sw.ts), not for everyone at install.
          globIgnores: ['**/stats.html', '**/quicksand-*.woff2', '**/newsreader-*.woff2'],
        },
        manifest: {
          name: 'FamilyFlow',
          short_name: 'FamilyFlow',
          description: 'Family health, growth, money and plans in one private place.',
          lang: 'km',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          orientation: 'portrait',
          theme_color: '#14171F',
          background_color: '#14171F',
          categories: ['lifestyle', 'productivity'],
          icons: [
            { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
          // Long-press the app icon (Android): give a dose or write down a temperature in two taps.
          shortcuts: [
            { name: 'ឲ្យថ្នាំ · Give medicine', short_name: 'ឲ្យថ្នាំ', url: '/?quick=give', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
            { name: 'សីតុណ្ហភាព · Temperature', short_name: 'សីតុណ្ហភាព', url: '/?quick=temp', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
            { name: 'Alerts', url: '/alerts', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
            { name: 'Health', url: '/health', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
          ],
        },
      }),
      ...(process.env.ANALYZE ? [visualizer({ open: true, filename: 'dist/stats.html' })] : []),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'),
        '@shared': path.resolve(__dirname, 'shared'),
      },
    },
    build: {
      cssMinify: 'lightningcss',
      sourcemap: false,
      target: 'es2020',
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return;
            if (id.includes('recharts') || id.includes('d3-') || id.includes('victory-vendor')) return 'vendor-recharts';
            if (id.includes('lucide-react')) return 'vendor-icons';
            if (id.includes('/react/') || id.includes('/react-dom/') || id.includes('/scheduler/')) return 'vendor-react';
          },
        },
      },
    },
  };
});
