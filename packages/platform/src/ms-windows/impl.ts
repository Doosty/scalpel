import { electronClipboard, electronShortcuts } from '../common/electron'
import { uiohookInput } from '../common/input'
import type { PlatformSettingsView } from '../common/platform-settings'
import { createOverlayWindowBackend } from '../overlay-window-backend'
import { windowsOverlaySupport } from './overlay-support'
import type { PlatformBoot, PlatformImplementation } from '../platform-impl'
import { currentEnv } from '../select'
import type { PlatformSettingsInput } from '../settings-view'
import type { PlatformEnv } from '../types'
import { isElevated as windowsIsElevated } from './elevation'

export function createPlatformImplementation(env: PlatformEnv): PlatformImplementation {
  return {
    services: {
      input: uiohookInput,
      shortcuts: electronShortcuts,
      clipboard: electronClipboard,
    },
    selectBackend: () => ({
      id: 'windows',
      backend: createOverlayWindowBackend(windowsOverlaySupport),
    }),
    isElevated: () => (env.platform === 'win32' ? windowsIsElevated() : false),
  }
}

/** The Windows settings view is not implemented yet. */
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
