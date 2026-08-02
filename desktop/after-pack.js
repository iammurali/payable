'use strict'

const path = require('path')
const fs = require('fs')

// electron-builder's extraResources applies a default ignore that silently
// drops node_modules — but the Next standalone bundle NEEDS its own bundled
// node_modules at runtime. So we copy the bundle into Resources ourselves.
module.exports = async function afterPack(context) {
  const appRoot = context.packager.projectDir
  const src = path.join(appRoot, '.next', 'standalone')

  const resources =
    context.electronPlatformName === 'darwin'
      ? path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`, 'Contents', 'Resources')
      : path.join(context.appOutDir, 'resources')

  const dest = path.join(resources, '.next', 'standalone')
  fs.rmSync(dest, { recursive: true, force: true })
  fs.cpSync(src, dest, { recursive: true })
  console.log(`  • copied standalone bundle (with node_modules) → ${dest}`)
}
