import { electronClipboard } from '../common/electron'
import { uiohookInput } from '../common/input'
import type { PlatformSettingsView } from '../common/platform-settings'
import { createOverlayWindowBackend } from '../overlay-window-backend'
import type { PlatformImplementation } from '../platform-impl'
import { detectOperatingSystem, selectBackend } from '../select'
import { currentEnv } from './select'
import type { PlatformSettingsInput } from '../settings-view'
import type { PlatformEnv } from '../types'
import { createLinuxClipboard } from './common/clipboard'
import { getLinuxDesktop } from './common/desktop'
import { isNativeWayland } from './common/display'
import { platformShortcuts } from './common/global-shortcuts'
import { createLinuxInput } from './common/input'
import { createLayerShellBackend } from './common/layer-shell/backend'
import { linuxRegularWindowMode } from './common/layer-shell/windowing'
import { nativeOverlayBackendId } from './common/native-overlay'
import { x11OverlaySupport } from './common/x11-xwayland/overlay-support'
import { createRegularWindowBackend } from './common/regular-window/backend'
import { linuxDesktopAdapter } from './desktops'
import { linuxSettingsView } from './linux-settings'

export { boot } from './boot'
export { currentEnv }

export function createPlatformImplementation(env: PlatformEnv): PlatformImplementation {
  const nativeWaylandClipboard =
    env.platform === 'linux' && isNativeWayland(env.argv) ? createLinuxClipboard(env) : null
  const linuxInput = env.platform === 'linux' ? createLinuxInput(env) : null

  return {
    services: {
      input: linuxInput ?? uiohookInput,
      shortcuts: platformShortcuts,
      clipboard: nativeWaylandClipboard ?? electronClipboard,
    },
    selectBackend: () => {
      // Boot registers the native overlay before feature code calls the facade,
      // so layer-shell wins over the X11 fallback without changing OS detection.
      if (linuxRegularWindowMode()) return { id: 'window', backend: createRegularWindowBackend() }

      const overlayId = nativeOverlayBackendId()
      if (overlayId === 'layer-shell' || overlayId === 'kwin-layer-shell') {
        return { id: overlayId, backend: createLayerShellBackend() }
      }

      const id = selectBackend(currentEnv())
      // Only the shared X11/XWayland overlay has a desktop-specific decoration
      // hook. Resolve it from the profile boot already selected; an Auto profile
      // has no compositor-specific integration here.
      const desktop = getLinuxDesktop()
      const x11Overlay = id === 'x11' && desktop !== 'auto' ? linuxDesktopAdapter(desktop).x11Overlay : undefined
      return { id, backend: createOverlayWindowBackend(x11OverlaySupport(x11Overlay)) }
    },
    isElevated: () => false,
  }
}

export function settingsView(input: PlatformSettingsInput = {}): PlatformSettingsView {
  const env = input.env ?? currentEnv()
  if (detectOperatingSystem(env) !== 'linux') return { available: false, sections: [] }
  return linuxSettingsView({ ...input, env })
}
