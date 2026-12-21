// The staging tree contains only runtime files. Keep paths real for Python and Proton.
const { execFileSync } = require('node:child_process')
const path = require('node:path')
module.exports = {
  async afterPack({electronPlatformName,appOutDir,packager,arch}) {
    const bundle=path.join(appOutDir,packager.appInfo.productFilename+'.app')
    const resources=electronPlatformName==='darwin'?path.join(bundle,'Contents/Resources'):path.join(appOutDir,'resources')
    await require('./extractor.cjs').bundleExtractor(electronPlatformName,resources,require('builder-util').Arch[arch])
    if (electronPlatformName==='darwin' && process.platform!=='darwin') {
      // apple-codesign can produce an ad hoc signature on a Linux build host.
      execFileSync('rcodesign',['sign',bundle],{stdio:'inherit'})
    }
  },
  extraMetadata: { ktbDistribution: process.env.KTB_MANAGED==='1'?'managed':'standalone' },
  appId: 'com.neg-zero.ktb',
  productName: 'KTB',
  directories: { app: '../dist/app', output: '../dist/release', buildResources: '../dist/resources' },
  electronVersion: '45.8.2',
  asar: false,
  npmRebuild: false,
  artifactName: 'KTB-${version}-${os}-${arch}.${ext}',
  icon: 'icon.png',
  linux: { category: 'Game', executableName: 'ktb', syncDesktopName: true, target: 'AppImage' },
  win: { target: 'portable' },
  mac: { category: 'public.app-category.utilities', target: 'zip', identity: '-', hardenedRuntime: false }
}
