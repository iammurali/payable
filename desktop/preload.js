'use strict'

const { contextBridge, ipcRenderer } = require('electron')

// Minimal, context-isolated bridge. Kept tiny on purpose — the app is a normal
// web app; this only exposes a few desktop niceties.
contextBridge.exposeInMainWorld('payableDesktop', {
  version: () => ipcRenderer.invoke('app:version'),
  revealDataFolder: () => ipcRenderer.invoke('app:reveal-data'),
  checkForUpdates: () => ipcRenderer.invoke('update:check-now'),
})
