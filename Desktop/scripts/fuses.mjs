// Closes the ways Electron lets another program on the Mac use the app as its own: started as plain
// Node, or with code of its own loaded, it would have the app's Keychain items and permissions.
// Read from the program itself, so it has to happen before signing. docs/agents/desktop.md has the why.
import { flipFuses, FuseState, FuseV1Options, FuseVersion, getCurrentFuseWire } from '@electron/fuses'

const wanted = {
  [FuseV1Options.RunAsNode]: false,
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
  [FuseV1Options.EnableNodeCliInspectArguments]: false,
  // Nothing here is loaded from `file://`.
  [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
  // It would ask the Keychain at every start, and the only cookie is one launch's secret.
  [FuseV1Options.EnableCookieEncryption]: false,
  // Both need an asar, which the server inside can't run from.
  [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: false,
  [FuseV1Options.OnlyLoadAppFromAsar]: false,
  // As Electron ships them.
  [FuseV1Options.LoadBrowserProcessSpecificV8Snapshot]: false,
  [FuseV1Options.WasmTrapHandlers]: true
}

/** An Electron with a switch that isn't above fails here: decide on it, don't inherit it. */
export async function closeFuses(app) {
  await flipFuses(app, { version: FuseVersion.V1, strictlyRequireAllFuses: true, ...wanted })
  const wire = await getCurrentFuseWire(app)
  for (const [fuse, on] of Object.entries(wanted)) {
    if (wire[fuse] !== (on ? FuseState.ENABLE : FuseState.DISABLE)) throw new Error(`Electron’s ${FuseV1Options[fuse]} switch didn’t change in ${app}`)
  }
}
