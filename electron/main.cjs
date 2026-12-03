const { app, BrowserWindow, Menu, dialog, nativeImage, nativeTheme, shell } = require('electron');
const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');

let mainWindow = null;
let serverHandle = null;
let isQuitting = false;

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function checkPortFree(port, host) {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.unref();
    tester.once('error', () => resolve(false));
    tester.once('listening', () => {
      tester.close(() => resolve(true));
    });
    tester.listen(port, host);
  });
}

async function findAvailablePort(preferredPort = 3411, host = '127.0.0.1') {
  for (let offset = 0; offset < 25; offset += 1) {
    const candidate = preferredPort + offset;
    if (await checkPortFree(candidate, host)) {
      return candidate;
    }
  }
  return new Promise((resolve, reject) => {
    const ephemeral = net.createServer();
    ephemeral.once('error', reject);
    ephemeral.once('listening', () => {
      const addr = ephemeral.address();
      const chosenPort = typeof addr === 'object' && addr ? addr.port : preferredPort;
      ephemeral.close(() => resolve(chosenPort));
    });
    ephemeral.listen(0, host);
  });
}

function waitForServerHealth(url, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;

  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(url, (res) => {
        res.resume();
        if (res.statusCode === 200) {
          resolve();
          return;
        }
        retryOrFail(new Error(`Health check returned status ${res.statusCode}`));
      });

      req.on('error', retryOrFail);
      req.setTimeout(1500, () => {
        req.destroy(new Error('Health check timed out'));
      });
    };

    const retryOrFail = (err) => {
      if (Date.now() >= deadline) {
        reject(err);
        return;
      }
      setTimeout(attempt, 150);
    };

    attempt();
  });
}

function buildAppMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [isMac ? { role: 'close' } : { role: 'quit' }],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(app.isPackaged ? [] : [{ type: 'separator' }, { role: 'toggleDevTools' }]),
      ],
    },
    {
      label: 'Window',
      submenu: [{ role: 'minimize' }, { role: 'zoom' }, ...(isMac ? [{ role: 'front' }] : [])],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createDesktopApp() {
  nativeTheme.themeSource = 'light';
  buildAppMenu();

  const appRoot = app.getAppPath();
  const distDir = path.join(appRoot, 'dist');
  const serverBundlePath = path.join(appRoot, 'dist-server', 'server.cjs');
  const pngIconPath = path.join(appRoot, 'assets', 'stewardship-ledger.png');
  const svgIconPath = path.join(appRoot, 'assets', 'stewardship-ledger.svg');
  const iconPath = fs.existsSync(pngIconPath) ? pngIconPath : svgIconPath;

  const isProd = app.isPackaged || process.env.NODE_ENV !== 'development';

  if (app.isPackaged) {
    const userDataDir = app.getPath('userData');
    const defaultDataDir = path.join(userDataDir, 'data');
    fs.mkdirSync(defaultDataDir, { recursive: true });
    process.chdir(userDataDir);
  }

  const preferredPort = Number(process.env.STEWARDSHIP_PORT || 3411);
  const port = await findAvailablePort(preferredPort, '127.0.0.1');

  process.env.STEWARDSHIP_EMBEDDED = '1';
  process.env.STEWARDSHIP_AUTO_EXIT = '0';
  process.env.STEWARDSHIP_DIST_DIR = distDir;
  process.env.HOST = '127.0.0.1';
  process.env.PORT = String(port);
  process.env.NODE_ENV = isProd ? 'production' : 'development';

  const { startServer } = require(serverBundlePath);
  serverHandle = await startServer({
    port,
    host: '127.0.0.1',
    isProd,
    distDir,
    autoExitOnWindowClose: false,
  });

  const serverUrl = `http://127.0.0.1:${serverHandle.port}`;
  await waitForServerHealth(`${serverUrl}/api/health`);

  const appIcon = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : null;
  if (process.platform === 'darwin' && app.dock && appIcon && !appIcon.isEmpty()) {
    app.dock.setIcon(appIcon);
  }

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 1024,
    minHeight: 700,
    title: 'Stewardship Ledger',
    icon: appIcon && !appIcon.isEmpty() ? appIcon : undefined,
    backgroundColor: '#f8fafc',
    show: false,
    autoHideMenuBar: process.platform !== 'darwin',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    }
  });

  // Prompt with native Save dialog (pre-populated in Downloads) for PDFs and DB backups
  mainWindow.webContents.session.on('will-download', (_event, item) => {
    const filename = item.getFilename();
    if (filename) {
      item.setSaveDialogOptions({
        defaultPath: path.join(app.getPath('downloads'), filename),
      });
    }
  });

  // Restrict navigation to the local Stewardship Ledger server
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (!targetUrl.startsWith(serverUrl)) {
      event.preventDefault();
      if (/^https?:\/\//i.test(targetUrl)) {
        void shell.openExternal(targetUrl);
      }
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url) && !url.startsWith(serverUrl)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  await mainWindow.loadURL(serverUrl);
}

app.whenReady().then(async () => {
  if (!gotSingleInstanceLock) {
    return;
  }
  try {
    await createDesktopApp();
  } catch (err) {
    const detail = err instanceof Error ? err.stack || err.message : String(err);
    dialog.showErrorBox('Stewardship Ledger Failed to Start', detail);
    app.quit();
  }
});

// Close the app & release the local SQLite .active lock when the window closes (on both Linux and macOS)
app.on('window-all-closed', () => {
  app.quit();
});

app.on('before-quit', (event) => {
  if (isQuitting || !serverHandle) {
    return;
  }
  event.preventDefault();
  isQuitting = true;
  const handle = serverHandle;
  serverHandle = null;
  Promise.resolve(handle.shutdown())
    .catch(() => {})
    .finally(() => {
      app.quit();
    });
});
