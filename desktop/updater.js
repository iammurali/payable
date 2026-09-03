'use strict'

const { dialog } = require('electron')

// OTA updates via electron-updater, reading GitHub Releases (see the `publish`
// block in electron-builder.yml). Auto-downloads silently in the background;
// only interrupts the user once a download is actually ready to install.
//
// macOS caveat: Squirrel.Mac verifies the code signature of a downloaded
// update before applying it. Unsigned builds (current default — see
// electron-builder.yml) will detect and download updates fine but fail at
// install time with a signature error. This is a packaging limitation, not a
// bug in this module — fix it by signing with a real Apple Developer ID.
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000 // 4 hours
const INITIAL_DELAY_MS = 10_000 // let boot finish before hitting the network

function initAutoUpdater({ log, win }) {
  // electron-updater is ESM-only in recent majors is not the issue here (it
  // ships CJS), but it does throw immediately if required outside a packaged
  // app without a dev-app-update.yml — callers must only invoke this when
  // app.isPackaged is true.
  const { autoUpdater } = require('electron-updater')

  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.logger = {
    info: (m) => log(`[update] ${m}`),
    warn: (m) => log(`[update:warn] ${m}`),
    error: (m) => log(`[update:err] ${m}`),
  }

  let dialogShown = false

  autoUpdater.on('checking-for-update', () => log('[update] checking for update…'))
  autoUpdater.on('update-not-available', (info) => log(`[update] up to date (${info.version})`))
  autoUpdater.on('update-available', (info) => log(`[update] downloading ${info.version}…`))
  autoUpdater.on('error', (err) => log(`[update:err] ${err && err.stack ? err.stack : err}`))
  autoUpdater.on('download-progress', (p) => log(`[update] downloading… ${Math.round(p.percent)}%`))

  autoUpdater.on('update-downloaded', (info) => {
    if (dialogShown) return
    dialogShown = true
    dialog
      .showMessageBox(win, {
        type: 'info',
        title: 'Update ready',
        message: `Payable ${info.version} has been downloaded.`,
        detail: 'Restart now to apply it, or it will install automatically the next time you quit the app.',
        buttons: ['Restart now', 'Later'],
        defaultId: 0,
        cancelId: 1,
      })
      .then((result) => {
        if (result.response === 0) autoUpdater.quitAndInstall()
        else dialogShown = false // allow re-prompting after the next check cycle
      })
  })

  const checkNow = () =>
    autoUpdater.checkForUpdates().catch((err) => log(`[update:err] check failed: ${err && err.message ? err.message : err}`))

  setTimeout(checkNow, INITIAL_DELAY_MS)
  setInterval(checkNow, CHECK_INTERVAL_MS)

  return { checkNow }
}

module.exports = { initAutoUpdater }
