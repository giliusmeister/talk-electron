const { contextBridge, ipcRenderer } = require('electron');

function notifyMainProcess() {
  ipcRenderer.send('web-notification-shown');
}

window.addEventListener('message', (event) => {
  if (event.source !== window || event.data?.source !== 'web-wrapper') {
    return;
  }

  if (event.data.type === 'notification-shown') {
    notifyMainProcess();
  }
});

function injectNotificationHook() {
  const target = document.documentElement || document.head || document.body;
  if (!target) {
    window.addEventListener('DOMContentLoaded', injectNotificationHook, { once: true });
    return;
  }

  const script = document.createElement('script');
  script.textContent = `
    (() => {
      if (window.__webWrapperNotificationHookInstalled) {
        return;
      }

      window.__webWrapperNotificationHookInstalled = true;

      function reportNotification() {
        window.postMessage({ source: 'web-wrapper', type: 'notification-shown' }, '*');
      }

      if (window.ServiceWorkerRegistration?.prototype?.showNotification) {
        const originalShowNotification = window.ServiceWorkerRegistration.prototype.showNotification;
        window.ServiceWorkerRegistration.prototype.showNotification = function wrappedShowNotification(...args) {
          reportNotification();
          return originalShowNotification.apply(this, args);
        };
      }
    })();
  `;

  target.appendChild(script);
  script.remove();
}

if (document.documentElement) {
  injectNotificationHook();
} else {
  window.addEventListener('DOMContentLoaded', injectNotificationHook, { once: true });
}

contextBridge.exposeInMainWorld('kpTalkShell', {
  platform: process.platform
});
