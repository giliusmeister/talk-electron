const { app, BrowserWindow, Menu, nativeImage, shell, session, Tray } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const PARTITION = 'persist:kp-talk';
const TRAY_ICON_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAO0lEQVR4nGPQ96//TwlmoKoBMIBLMTZ5rAZgMwSXHE4DkBXiEsfrBWyaSDKAGD7tAnEkG0BxUh6aBgAA+1BkH5hPSuUAAAAASUVORK5CYII=';
const DEFAULT_CONFIG = {
  appId: 'com.example.webwrapper',
  appName: 'Example Chat',
  siteUrl: 'https://chat.example.com',
  minimizeToTray: true,
  closeToTray: true
};

let mainWindow = null;
let appConfig = DEFAULT_CONFIG;
let tray = null;
let isQuitting = false;

function normalizeSiteUrl(rawUrl) {
  const parsed = new URL(rawUrl);
  parsed.hash = '';
  return parsed.toString();
}

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return {};
  }

  return fs.readFileSync(filePath, 'utf8')
    .split(/\r?\n/)
    .reduce((env, line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) {
        return env;
      }

      const separatorIndex = trimmed.indexOf('=');
      if (separatorIndex === -1) {
        return env;
      }

      const key = trimmed.slice(0, separatorIndex).trim();
      const value = trimmed.slice(separatorIndex + 1).trim().replace(/^"|"$/g, '');
      env[key] = value;
      return env;
    }, {});
}

function loadConfig() {
  const candidates = app.isPackaged
    ? [
        path.join(path.dirname(app.getPath('exe')), '.env'),
        path.join(process.resourcesPath, '.env')
      ]
    : [
        path.join(process.cwd(), '.env')
      ];

  const fileConfig = candidates.map(parseEnvFile).find((env) => Object.keys(env).length > 0) || {};
  const mergedConfig = { ...DEFAULT_CONFIG, ...fileConfig, ...process.env };

  return {
    appId: String(mergedConfig.APP_ID || mergedConfig.appId || DEFAULT_CONFIG.appId),
    appName: String(mergedConfig.APP_NAME || mergedConfig.appName || DEFAULT_CONFIG.appName),
    siteUrl: normalizeSiteUrl(mergedConfig.SITE_URL || mergedConfig.siteUrl || DEFAULT_CONFIG.siteUrl),
    minimizeToTray: parseBoolean(mergedConfig.MINIMIZE_TO_TRAY, DEFAULT_CONFIG.minimizeToTray),
    closeToTray: parseBoolean(mergedConfig.CLOSE_TO_TRAY, DEFAULT_CONFIG.closeToTray)
  };
}

function parseBoolean(value, fallback) {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }

  return ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
}

function getAppOrigin() {
  return new URL(appConfig.siteUrl).origin;
}

function isAllowedUrl(rawUrl) {
  try {
    return new URL(rawUrl).origin === getAppOrigin();
  } catch {
    return false;
  }
}

function isAllowedPermission(permission) {
  return permission === 'notifications' || permission === 'media';
}

function configureSession() {
  const talkSession = session.fromPartition(PARTITION);

  talkSession.setPermissionRequestHandler((webContents, permission, callback, details = {}) => {
    const requestUrl = details.requestingUrl || webContents.getURL();
    callback(isAllowedUrl(requestUrl) && isAllowedPermission(permission));
  });

  talkSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin, details = {}) => {
    const origin = requestingOrigin || details.requestingUrl || details.securityOrigin || '';
    return isAllowedUrl(origin) && isAllowedPermission(permission);
  });
}

function openExternal(url) {
  if (/^https?:\/\//i.test(url)) {
    shell.openExternal(url);
  }
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }

  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }

  mainWindow.show();
  mainWindow.focus();
}

function quitApp() {
  isQuitting = true;
  app.quit();
}

function createTrayImage() {
  const image = nativeImage.createFromBuffer(Buffer.from(TRAY_ICON_PNG_BASE64, 'base64'));
  return image.resize({ width: 16, height: 16 });
}

function createTrayIcon() {
  const icon = createTrayImage();
  tray = new Tray(icon);
  tray.setToolTip(appConfig.appName);
  tray.setContextMenu(Menu.buildFromTemplate([
    {
      label: 'Show',
      click: showMainWindow
    },
    {
      label: 'Reload',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.reload();
        }
      }
    },
    { type: 'separator' },
    {
      label: 'Exit',
      click: quitApp
    }
  ]));

  tray.on('click', showMainWindow);
  tray.on('double-click', showMainWindow);
}

function configureAppMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: 'File',
      submenu: [
        {
          label: 'Show',
          click: showMainWindow
        },
        {
          label: 'Reload',
          accelerator: 'CmdOrCtrl+R',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.reload();
            }
          }
        },
        { type: 'separator' },
        {
          label: 'Exit',
          accelerator: 'CmdOrCtrl+Q',
          click: quitApp
        }
      ]
    }
  ]));
}

function createWindow() {
  configureSession();

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 900,
    minHeight: 620,
    title: appConfig.appName,
    autoHideMenuBar: false,
    show: false,
    backgroundColor: '#ffffff',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      partition: PARTITION,
      preload: path.join(__dirname, 'preload.cjs')
    }
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('minimize', (event) => {
    if (appConfig.minimizeToTray) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting && appConfig.closeToTray) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedUrl(url)) {
      return { action: 'allow' };
    }

    openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedUrl(url)) {
      event.preventDefault();
      openExternal(url);
    }
  });

  mainWindow.webContents.on('page-title-updated', (event) => {
    event.preventDefault();
    if (mainWindow) {
      mainWindow.setTitle(appConfig.appName);
    }
  });

  mainWindow.webContents.on('render-process-gone', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.loadURL(appConfig.siteUrl);
    }
  });

  mainWindow.loadURL(appConfig.siteUrl);
}

app.whenReady().then(() => {
  appConfig = loadConfig();
  app.setAppUserModelId(appConfig.appId);
  app.name = appConfig.appName;
  createTrayIcon();
  configureAppMenu();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (isQuitting && process.platform !== 'darwin') {
    app.quit();
  }
});
