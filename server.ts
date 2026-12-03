import 'dotenv/config';
import express, { type Express } from 'express';
import fs from 'fs';
import type { Server } from 'http';
import path from 'path';
import { dbManager } from './src/server/dbManager.ts';
import { createApiRouter } from './src/server/routes.ts';

export interface StartServerOptions {
  port?: number;
  host?: string;
  isProd?: boolean;
  distDir?: string;
  autoExitOnWindowClose?: boolean;
}

export interface StartedServer {
  app: Express;
  server: Server;
  port: number;
  shutdown: () => Promise<void>;
}

export async function startServer(options: StartServerOptions = {}): Promise<StartedServer> {
  const port = options.port ?? Number(process.env.PORT || 3000);
  const host = options.host ?? (process.env.HOST || '0.0.0.0');
  const isProd = options.isProd ?? (process.env.NODE_ENV === 'production');
  const distDir =
    options.distDir ||
    process.env.STEWARDSHIP_DIST_DIR ||
    path.resolve(process.cwd(), 'dist');
  const autoExitOnWindowClose =
    options.autoExitOnWindowClose ?? process.env.STEWARDSHIP_AUTO_EXIT === '1';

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
  let triggerShutdown: (() => Promise<void>) | null = null;

  if (autoExitOnWindowClose) {
    startupWatchdogTimer = setTimeout(() => {
      if (!hasEverConnected && triggerShutdown) {
        void triggerShutdown().then(() => process.exit(0));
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
            void triggerShutdown().then(() => process.exit(0));
          }
        }, 3500);
        idleShutdownTimer.unref();
      }
    });
  });

  app.use('/api', createApiRouter());

  let viteServer: { middlewares: express.RequestHandler; close: () => Promise<void> } | null = null;

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    viteServer = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(viteServer.middlewares);
  } else {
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

  const server = await new Promise<Server>((resolve, reject) => {
    const srv = app.listen(port, host, () => {
      console.log(`Stewardship Ledger running at http://${host}:${port}`);
      resolve(srv);
    });
    srv.once('error', reject);
  });

  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;

  let shuttingDown = false;
  let shutdownPromise: Promise<void> | null = null;

  const shutdown = () => {
    if (shutdownPromise) return shutdownPromise;
    shuttingDown = true;
    shutdownPromise = (async () => {
      if (idleShutdownTimer) {
        clearTimeout(idleShutdownTimer);
        idleShutdownTimer = null;
      }
      if (startupWatchdogTimer) {
        clearTimeout(startupWatchdogTimer);
        startupWatchdogTimer = null;
      }
      dbManager.closeDatabase();
      if (viteServer) {
        try {
          await viteServer.close();
        } catch {
          // Ignore vite close errors on shutdown
        }
      }
      await new Promise<void>((resolve) => {
        const timeout = setTimeout(resolve, 1500);
        timeout.unref();
        server.close(() => {
          clearTimeout(timeout);
          resolve();
        });
        server.closeAllConnections?.();
      });
    })();
    return shutdownPromise;
  };
  triggerShutdown = shutdown;

  if (!shuttingDown) {
    process.on('exit', () => {
      dbManager.closeDatabase();
    });
  }

  return { app, server, port: actualPort, shutdown };
}

if (process.env.STEWARDSHIP_EMBEDDED !== '1') {
  startServer()
    .then(({ shutdown }) => {
      const handleSignal = () => {
        void shutdown().then(() => process.exit(0));
      };
      process.on('SIGINT', handleSignal);
      process.on('SIGTERM', handleSignal);
    })
    .catch((err) => {
      console.error('Failed to start Stewardship Ledger:', err);
      dbManager.closeDatabase();
      process.exit(1);
    });
}
