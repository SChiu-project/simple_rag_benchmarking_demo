import { defineConfig, loadEnv } from 'vite';
import { handlers } from './lib/handlers.js';
import { auth } from './lib/auth.js';
import { defaults } from './lib/defaults.js';
import { sessions } from './lib/sessions.js';
import evaluate from './api/evaluate.js';
import { reviewer } from './lib/review.js';
import { REVIEW_LIMITS } from './lib/review-core.js';
import { LIMITS } from './lib/limits.js';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), ['OPENROUTER_', 'ADMIN_', 'BLOB_', 'VERCEL_OIDC_TOKEN', 'JUDGE_', 'REVIEW_']);
  for (const [key, value] of Object.entries(env)) if (value) process.env[key] = value;
  return {
    plugins: [{
      // Stamps the built page with the deployed commit so "is the live app running
      // my push?" is one curl away. Vercel exposes the SHA to the build.
      name: 'build-stamp',
      transformIndexHtml: () => [{ tag: 'meta', attrs: { name: 'prompt-bench-build', content: (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7) || 'dev' }, injectTo: 'head' }],
    }, {
      name: 'local-api',
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          const path = req.url?.split('?')[0];
          const handler = path === '/api/models' ? handlers.models : path === '/api/benchmark' ? handlers.benchmark : path === '/api/auth' ? auth.handler : path === '/api/defaults' ? defaults.handler : path === '/api/upload' ? defaults.uploadHandler : path === '/api/sessions' ? sessions.handler : path === '/api/evaluate' ? evaluate : path === '/api/review' ? reviewer.handler : null;
          if (!handler) return next();
          res.status = code => { res.statusCode = code; return res; };
          res.json = value => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(value)); };
          if (req.method === 'POST') {
            const maxBytes = path === '/api/defaults' ? LIMITS.defaultsBytes : path === '/api/sessions' ? LIMITS.runBytes + 1024 * 1024 : path === '/api/evaluate' ? LIMITS.judgeRequestBytes : path === '/api/review' ? REVIEW_LIMITS.requestBytes : LIMITS.requestBytes;
            let size = 0; const chunks = [];
            for await (const chunk of req) {
              size += chunk.length;
              if (size > maxBytes) return res.status(413).json({ error: path === '/api/defaults' ? 'Project data exceeds 3 MiB.' : 'Request is too large (maximum 2 MiB).' });
              chunks.push(chunk);
            }
            req.body = Buffer.concat(chunks).toString('utf8');
          }
          await handler(req, res);
        });
      },
    }],
  };
});
