import express from 'express';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import helmet from 'helmet';
import { initDatabase } from './server/db';
import { createApiRouter } from './server/routes';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProduction =
  process.env.NODE_ENV === 'production' ||
  (typeof __filename !== 'undefined' && __filename.endsWith('.cjs'));

// Initialize relational SQLite store and seed configuration before serving requests
initDatabase();

// Security headers configured safely for iframe preview & SPA assets
app.set('trust proxy', 1);
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    frameguard: false,
  })
);

const allowedOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && allowedOrigins.includes(origin.replace(/\/+$/, ''))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Captain-Phone');
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
  }
  next();
});

app.use(express.json({ limit: '1mb' }));

// Mount tournament API routes
app.use('/api', createApiRouter());

// Return JSON 404 for unmatched API endpoints instead of SPA HTML
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// API error handler (prevents leaking stack traces)
app.use('/api', (err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'Uploaded screenshot exceeds the 2 MB limit.' });
  }
  console.error('Unhandled API error:', err?.message || 'Unknown error');
  res.status(500).json({ error: 'Internal server error.' });
});

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const cwdDistPath = path.resolve(process.cwd(), 'dist');
    const distPath = fs.existsSync(path.join(cwdDistPath, 'index.html'))
      ? cwdDistPath
      : path.resolve(__dirname);

    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
    }

    app.get('*', (req, res) => {
      if (req.path === '/api' || req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'API endpoint not found.' });
      }
      const indexPath = path.join(distPath, 'index.html');
      if (!fs.existsSync(indexPath)) {
        return res.status(503).send('Frontend build not found. Run npm run build first.');
      }
      return res.sendFile(indexPath);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `College Esports Championship server running in ${isProduction ? 'production' : 'development'} mode on http://0.0.0.0:${PORT}`
    );
  });
}

startServer();
