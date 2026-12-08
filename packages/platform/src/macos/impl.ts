import { electronClipboard, electronShortcuts } from '../common/electron'
import { uiohookInput } from '../common/input'
import type { PlatformSettingsView } from '../common/platform-settings'
import { createOverlayWindowBackend } from '../overlay-window-backend'
import type { PlatformImplementation } from '../platform-impl'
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
      backend: createOverlayWindowBackend('macos'),
    }),
    isElevated: () => false,
  }
}

/** macOS settings are not implemented yet. */
export function settingsView(_input: PlatformSettingsInput = {}): PlatformSettingsView {
  return { available: false, sections: [] }
}
