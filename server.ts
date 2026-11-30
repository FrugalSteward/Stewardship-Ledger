import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { dbManager } from './src/server/dbManager.ts';
import { createApiRouter } from './src/server/routes.ts';

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const isProd = process.env.NODE_ENV === 'production';
const autoExitOnWindowClose = process.env.STEWARDSHIP_AUTO_EXIT === '1';

async function startServer() {
  const app = express();

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  let activeSessions = 0;
  let hasEverConnected = false;
  let idleShutdownTimer: ReturnType<typeof setTimeout> | null = null;
  let startupWatchdogTimer: ReturnType<typeof setTimeout> | null = null;
  let triggerShutdown: (() => void) | null = null;

  if (autoExitOnWindowClose) {
    startupWatchdogTimer = setTimeout(() => {
      if (!hasEverConnected && triggerShutdown) {
        triggerShutdown();
      }
    }, 60000);
    startupWatchdogTimer.unref();
  }

  app.get('/api/session/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(': connected\n\n');

    activeSessions += 1;
    hasEverConnected = true;

    if (startupWatchdogTimer) {
      clearTimeout(startupWatchdogTimer);
      startupWatchdogTimer = null;
    }
    if (idleShutdownTimer) {
      clearTimeout(idleShutdownTimer);
      idleShutdownTimer = null;
    }

    const heartbeat = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': ping\n\n');
      }
    }, 20000);
    heartbeat.unref();

    req.on('close', () => {
      clearInterval(heartbeat);
      activeSessions = Math.max(0, activeSessions - 1);
      if (autoExitOnWindowClose && hasEverConnected && activeSessions === 0) {
        if (idleShutdownTimer) clearTimeout(idleShutdownTimer);
        idleShutdownTimer = setTimeout(() => {
          if (activeSessions === 0 && triggerShutdown) {
            triggerShutdown();
          }
        }, 3500);
        idleShutdownTimer.unref();
      }
    });
  });

  app.use('/api', createApiRouter());

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(`Stewardship Ledger running at http://localhost:${PORT}`);
  });

  let shuttingDown = false;
  const gracefulShutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    if (idleShutdownTimer) clearTimeout(idleShutdownTimer);
    if (startupWatchdogTimer) clearTimeout(startupWatchdogTimer);
    dbManager.closeDatabase();
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 2000).unref();
  };
  triggerShutdown = gracefulShutdown;

  process.on('SIGINT', gracefulShutdown);
  process.on('SIGTERM', gracefulShutdown);
  process.on('exit', () => {
    dbManager.closeDatabase();
  });
}

startServer().catch((err) => {
  console.error('Failed to start Stewardship Ledger:', err);
  dbManager.closeDatabase();
  process.exit(1);
});
