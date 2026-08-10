const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('kpTalkShell', {
  platform: process.platform
});
