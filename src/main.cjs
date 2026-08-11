const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, Notification, shell, session, Tray } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const TRAY_ICON_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAO0lEQVR4nGPQ96//TwlmoKoBMIBLMTZ5rAZgMwSXHE4DkBXiEsfrBWyaSDKAGD7tAnEkG0BxUh6aBgAA+1BkH5hPSuUAAAAASUVORK5CYII=';
const TRAY_ICON_UNREAD_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAASklEQVR4nGPQ96//TwlmIKQAHeA1AFkRDDzT0kLB6AZhNQCXZmRDCBqASzO6IcPVABib7ECkOBrxRS26PEEDCMkTTMoU54XBbwAAMnxwg38tGz8AAAAASUVORK5CYII=';
const DEFAULT_CONFIG = {
  appId: 'com.example.webwrapper',
  appName: 'Example Chat',
  siteUrl: 'https://chat.example.com',
  sessionPartition: 'example-chat',
  minimizeToTray: true,
  closeToTray: true,
  unreadBadgeOnNotification: true,
  showUnreadNotificationFallback: true
};

let mainWindow = null;
let appConfig = DEFAULT_CONFIG;
let tray = null;
let isQuitting = false;
let hasUnreadNotification = false;
let lastNormalTitle = '';
let lastNotifiedUnreadTitle = '';
let currentPageTitle = '';
let pendingUnreadNotificationTimer = null;
const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow();
  });
}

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
    sessionPartition: normalizeSessionPartition(
      mergedConfig.SESSION_PARTITION || mergedConfig.sessionPartition || DEFAULT_CONFIG.sessionPartition
    ),
    minimizeToTray: parseBoolean(mergedConfig.MINIMIZE_TO_TRAY, DEFAULT_CONFIG.minimizeToTray),
    closeToTray: parseBoolean(mergedConfig.CLOSE_TO_TRAY, DEFAULT_CONFIG.closeToTray),
    unreadBadgeOnNotification: parseBoolean(
      mergedConfig.UNREAD_BADGE_ON_NOTIFICATION,
      DEFAULT_CONFIG.unreadBadgeOnNotification
    ),
    showUnreadNotificationFallback: parseBoolean(
      mergedConfig.SHOW_UNREAD_NOTIFICATION_FALLBACK,
      DEFAULT_CONFIG.showUnreadNotificationFallback
    )
  };
}

function normalizeSessionPartition(value) {
  const rawValue = String(value || DEFAULT_CONFIG.sessionPartition).trim();
  const partitionName = rawValue
    .replace(/^persist:/, '')
    .replace(/[^a-z0-9._-]+/gi, '-')
    .replace(/^-+|-+$/g, '');

  return `persist:${partitionName || DEFAULT_CONFIG.sessionPartition}`;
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
  const talkSession = getAppSession();

  talkSession.setPermissionRequestHandler((webContents, permission, callback, details = {}) => {
    const requestUrl = details.requestingUrl || details.embeddingOrigin || details.securityOrigin || '';
    const pageUrl = webContents.getURL();
    callback((isAllowedUrl(requestUrl) || isAllowedUrl(pageUrl)) && isAllowedPermission(permission));
  });

  talkSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin, details = {}) => {
    const origin = requestingOrigin || details.requestingUrl || details.securityOrigin || '';
    return isAllowedUrl(origin) && isAllowedPermission(permission);
  });
}

function getAppSession() {
  return session.fromPartition(appConfig.sessionPartition);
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

async function clearAppCache() {
  await getAppSession().clearCache();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.reload();
  }
}

async function clearSessionAndReload() {
  const result = await dialog.showMessageBox(mainWindow || undefined, {
    type: 'warning',
    buttons: ['Cancel', 'Clear Session'],
    defaultId: 0,
    cancelId: 0,
    title: 'Clear Session',
    message: 'Clear saved session data and log out?',
    detail: 'This removes cookies, local storage, cache, and other saved site data for this wrapper profile.'
  });

  if (result.response !== 1) {
    return;
  }

  const appSession = getAppSession();
  await appSession.clearStorageData();
  await appSession.clearCache();
  setUnreadNotification(false);

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.loadURL(appConfig.siteUrl);
    showMainWindow();
  }
}

function createReloadMenuItem() {
  return {
    label: 'Reload',
    accelerator: 'CmdOrCtrl+R',
    click: () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.reload();
      }
    }
  };
}

function createClearCacheMenuItem() {
  return {
    label: 'Clear and Reload',
    click: () => {
      clearAppCache().catch((error) => {
        console.error('Failed to clear cache:', error);
      });
    }
  };
}

function createClearSessionMenuItem() {
  return {
    label: 'Clear Session / Logout',
    click: () => {
      clearSessionAndReload().catch((error) => {
        console.error('Failed to clear session:', error);
      });
    }
  };
}

function createTestNotificationMenuItem() {
  return {
    label: 'Test Notification',
    click: showTestNotification
  };
}

function createTrayImage(unread = false) {
  const base64 = unread ? TRAY_ICON_UNREAD_PNG_BASE64 : TRAY_ICON_PNG_BASE64;
  const image = nativeImage.createFromBuffer(Buffer.from(base64, 'base64'));
  return image.resize({ width: 16, height: 16 });
}

function updateTrayIcon() {
  if (!tray) {
    return;
  }

  tray.setImage(createTrayImage(hasUnreadNotification));
  tray.setToolTip(hasUnreadNotification ? `${appConfig.appName} - unread messages` : appConfig.appName);
}

function setUnreadNotification(value) {
  if (hasUnreadNotification === value) {
    return;
  }

  hasUnreadNotification = value;
  updateTrayIcon();
}

function showUnreadNativeNotification(title) {
  const unreadTitle = String(title || '').trim();
  if (
    !appConfig.showUnreadNotificationFallback
    || !unreadTitle
    || unreadTitle === lastNormalTitle
    || unreadTitle === lastNotifiedUnreadTitle
    || !Notification.isSupported()
  ) {
    return;
  }

  lastNotifiedUnreadTitle = unreadTitle;
  new Notification({
    title: appConfig.appName,
    body: 'New unread messages'
  }).show();
}

function cancelPendingUnreadNotification() {
  if (!pendingUnreadNotificationTimer) {
    return;
  }

  clearTimeout(pendingUnreadNotificationTimer);
  pendingUnreadNotificationTimer = null;
}

function scheduleUnreadNativeNotification(title) {
  const unreadTitle = String(title || '').trim();
  if (
    !appConfig.showUnreadNotificationFallback
    || !unreadTitle
    || unreadTitle === lastNormalTitle
    || unreadTitle === lastNotifiedUnreadTitle
  ) {
    return;
  }

  cancelPendingUnreadNotification();
  pendingUnreadNotificationTimer = setTimeout(() => {
    pendingUnreadNotificationTimer = null;
    if (currentPageTitle === unreadTitle && titleLooksUnread(currentPageTitle)) {
      showUnreadNativeNotification(unreadTitle);
    }
  }, 800);
}

function showTestNotification() {
  if (!Notification.isSupported()) {
    dialog.showMessageBox(mainWindow || undefined, {
      type: 'warning',
      title: 'Notifications',
      message: 'Native notifications are not supported in this environment.'
    });
    return;
  }

  new Notification({
    title: appConfig.appName,
    body: 'Test notification'
  }).show();
}

function shouldUseTrayUnreadBadge() {
  return (
    appConfig.unreadBadgeOnNotification
    && mainWindow
    && !mainWindow.isDestroyed()
  );
}

function titleLooksUnread(title) {
  return /^\s*\(\d+\)/.test(String(title || ''));
}

function handlePageTitleUpdated(title) {
  const pageTitle = String(title || '').trim();
  currentPageTitle = pageTitle;
  const isUnreadTitle = titleLooksUnread(pageTitle);

  if (isUnreadTitle) {
    if (shouldUseTrayUnreadBadge()) {
      setUnreadNotification(true);
    }
    scheduleUnreadNativeNotification(pageTitle);
    return;
  }

  cancelPendingUnreadNotification();
  lastNormalTitle = pageTitle;
  lastNotifiedUnreadTitle = '';
  setUnreadNotification(false);
}

function createTrayIcon() {
  tray = new Tray(createTrayImage(false));
  tray.setToolTip(appConfig.appName);
  tray.setContextMenu(Menu.buildFromTemplate([
    {
      label: 'Show',
      click: showMainWindow
    },
    createReloadMenuItem(),
    createClearCacheMenuItem(),
    createTestNotificationMenuItem(),
    createClearSessionMenuItem(),
    { type: 'separator' },
    {
      label: 'Exit',
      click: quitApp
    }
  ]));

  tray.on('click', showMainWindow);
  tray.on('double-click', showMainWindow);
  updateTrayIcon();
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
        createReloadMenuItem(),
        createClearCacheMenuItem(),
        createTestNotificationMenuItem(),
        createClearSessionMenuItem(),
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

function showWebContextMenu(params) {
  const menuTemplate = [];

  if (params.isEditable) {
    menuTemplate.push(
      { role: 'undo', enabled: params.editFlags.canUndo },
      { role: 'redo', enabled: params.editFlags.canRedo },
      { type: 'separator' },
      { role: 'cut', enabled: params.editFlags.canCut },
      { role: 'copy', enabled: params.editFlags.canCopy },
      { role: 'paste', enabled: params.editFlags.canPaste },
      { role: 'selectAll', enabled: params.editFlags.canSelectAll }
    );
  } else if (params.selectionText) {
    menuTemplate.push(
      { role: 'copy', enabled: params.editFlags.canCopy },
      { role: 'selectAll', enabled: params.editFlags.canSelectAll }
    );
  }

  if (params.linkURL) {
    if (menuTemplate.length > 0) {
      menuTemplate.push({ type: 'separator' });
    }

    menuTemplate.push(
      {
        label: 'Open Link',
        click: () => {
          openExternal(params.linkURL);
        }
      },
      {
        label: 'Copy Link',
        click: () => {
          clipboard.writeText(params.linkURL);
        }
      }
    );
  }

  if (menuTemplate.length === 0) {
    menuTemplate.push(
      { role: 'back', enabled: mainWindow?.webContents.canGoBack() },
      { role: 'forward', enabled: mainWindow?.webContents.canGoForward() },
      createReloadMenuItem()
    );
  }

  Menu.buildFromTemplate(menuTemplate).popup({ window: mainWindow });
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
      partition: appConfig.sessionPartition,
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

  mainWindow.webContents.on('page-title-updated', (event, title) => {
    event.preventDefault();
    handlePageTitleUpdated(title);
    if (mainWindow) {
      mainWindow.setTitle(appConfig.appName);
    }
  });

  mainWindow.webContents.on('context-menu', (_event, params) => {
    showWebContextMenu(params);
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
  ipcMain.on('web-notification-shown', () => {
    if (shouldUseTrayUnreadBadge()) {
      setUnreadNotification(true);
    }
  });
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
