import { electronClipboard, electronShortcuts } from '../common/electron'
import { uiohookInput } from '../common/input'
import type { PlatformSettingsView } from '../common/platform-settings'
import { identityScreenDip } from '../common/screen-dip'
import { createOverlayWindowBackend } from '../overlay-window-backend'
import type { PlatformBoot, PlatformImplementation } from '../platform-impl'
import { currentEnv } from '../select'
import type { PlatformSettingsInput } from '../settings-view'
import type { PlatformEnv } from '../types'

export function createPlatformImplementation(_env: PlatformEnv): PlatformImplementation {
  return {
    services: {
      input: uiohookInput,
      shortcuts: electronShortcuts,
      clipboard: electronClipboard,
    },
    selectBackend: () => ({
      id: 'macos',
      backend: createOverlayWindowBackend({ screenDip: identityScreenDip }),
    }),
    isElevated: () => false,
  }
}

/** macOS settings are not implemented yet. */
export function settingsView(_input: PlatformSettingsInput = {}): PlatformSettingsView {
  return { available: false, sections: [] }
}

export { currentEnv }

export const boot: PlatformBoot = {
  preparePlatformLaunch: () => null,
  restartPlatformArgs: (env) => env.argv.slice(1),
  applyPlatformDefaults: () => {},
  startPlatform: () => {},
  warmToolCaches: () => Promise.resolve(),
  applyPlatformPreference: () => {},
  startNativeWaylandSupport: () => {},
}
