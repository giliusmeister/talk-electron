const { app, BrowserWindow, shell, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const PARTITION = 'persist:kp-talk';
const DEFAULT_CONFIG = {
  appId: 'com.example.webwrapper',
  appName: 'Example Chat',
  siteUrl: 'https://chat.example.com'
};

let mainWindow = null;
let appConfig = DEFAULT_CONFIG;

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
    siteUrl: normalizeSiteUrl(mergedConfig.SITE_URL || mergedConfig.siteUrl || DEFAULT_CONFIG.siteUrl)
  };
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

function createWindow() {
  configureSession();

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 900,
    minHeight: 620,
    title: appConfig.appName,
    autoHideMenuBar: true,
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
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
