// server.ts
import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { apiRouter } from './src/routes/api.ts';
import { masterRouter } from './src/routes/master.ts';
import { attachChatWebSocketServer } from './src/lib/chat-ws.ts';

const app = express();
const PORT = 3000;

app.set('trust proxy', 1);
app.locals.isRuntimeServer = true;
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (req.path.startsWith('/api')) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
});
app.use('/api/chat', express.json({ limit: '16mb' }));
app.use(express.json({ limit: '3mb' }));

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'HIBA LOS API',
    timestamp: new Date().toISOString(),
  });
});

// Mount secure API routes
app.use(apiRouter);
app.use(masterRouter);

// Ensure unmatched /api/* routes never fall through to SPA HTML
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Endpoint API tidak ditemukan.', code: 'API_NOT_FOUND' });
});

async function startServer() {
  const server = http.createServer(app);
  attachChatWebSocketServer(server);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`HIBA LOS Backend running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
