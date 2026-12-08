import {
  PLATFORM_SETTING_IDS,
  findPlatformSetting,
  type PlatformSettingId,
  type PlatformSettingsView,
  type PlatformWindowingMode,
} from '../common/platform-settings'
import { reportBreadcrumb } from '../common/diagnostics'
import { detectOperatingSystem } from '../select'
import { currentEnv, type DesktopEnvironment } from './select'
import type { PlatformEnv } from '../types'
import { toLinuxClipboardBackend, type LinuxClipboardBackend } from './common/clipboard-backend'
import { isNativeWayland, toLinuxDisplayMode } from './common/display'
import { toLinuxShortcutBackend, type LinuxShortcutBackend } from './common/global-shortcuts'
import { toLinuxInputBackend, type LinuxInputBackend } from './common/input-backend'
import { defaultLinuxLayerShellCapability, toLinuxWindowingMode } from './common/layer-shell/windowing'
import { linuxSettingsView } from './linux-settings'

export interface LinuxEffectiveBackendsSnapshot {
  platform: 'linux'
  nativeWayland: boolean
  displayMode: 'x11' | 'wayland'
  /** Persisted selector value; `displayMode` is what this process runs. */
  savedDisplayMode: 'x11' | 'wayland'
  windowing: {
    preference: PlatformWindowingMode
    resolved: string
    layerShellAvailable: boolean
    layerShellReasonKey?: string
    nativeOverlayBackendId?: string
  }
  shortcuts: { preference: LinuxShortcutBackend; resolved: string }
  clipboard: { preference: LinuxClipboardBackend; resolved: string }
  input: { preference: LinuxInputBackend; resolved: string }
}

function descriptor(view: PlatformSettingsView, id: PlatformSettingId): { preference: string; resolved: string } {
  const setting = findPlatformSetting(view, id)
  return {
    preference: setting?.value ?? 'auto',
    resolved: setting?.appliedValue ?? setting?.value ?? 'auto',
  }
}

/** Diagnostic snapshot of resolved Linux backends for the current process.
 *  Derived from the same view the settings tab renders, so the log can never
 *  disagree with the selectors after display-server normalization. */
export function resolveLinuxEffectiveBackendsSnapshot(
  input: {
    env?: PlatformEnv
    desktopEnvironment?: unknown
    detectedDesktop?: DesktopEnvironment
    windowingMode?: unknown
    shortcutBackend?: unknown
    clipboardBackend?: unknown
    inputBackend?: unknown
    displayMode?: unknown
  } = {},
): LinuxEffectiveBackendsSnapshot | null {
  const env = input.env ?? currentEnv()
  if (detectOperatingSystem(env) !== 'linux') return null

  const nativeWayland = isNativeWayland(env.argv)
  // The running process is authoritative; the saved mode is reported separately.
  const displayMode = nativeWayland ? 'wayland' : 'x11'
  const savedDisplayMode = toLinuxDisplayMode(input.displayMode)
  const layerShell = defaultLinuxLayerShellCapability()

  const view = linuxSettingsView({
    env,
    displayMode: input.displayMode,
    desktopEnvironment: input.desktopEnvironment,
    detectedDesktop: input.detectedDesktop,
    windowingMode: input.windowingMode,
    shortcutBackend: input.shortcutBackend,
    clipboardBackend: input.clipboardBackend,
    inputBackend: input.inputBackend,
    layerShellCapability: layerShell,
  })

  const windowing = descriptor(view, PLATFORM_SETTING_IDS.windowingMode)
  const shortcuts = descriptor(view, PLATFORM_SETTING_IDS.shortcutBackend)
  const clipboard = descriptor(view, PLATFORM_SETTING_IDS.clipboardBackend)
  const inputBackend = descriptor(view, PLATFORM_SETTING_IDS.inputBackend)

  // A stored preference that cannot apply on this display server is shown as
  // Auto; leave a debug trail so a user can see why their choice was ignored.
  const normalized = [
    ['windowingMode', toLinuxWindowingMode(input.windowingMode), windowing.preference],
    ['shortcutBackend', toLinuxShortcutBackend(input.shortcutBackend), shortcuts.preference],
    ['clipboardBackend', toLinuxClipboardBackend(input.clipboardBackend), clipboard.preference],
    ['inputBackend', toLinuxInputBackend(input.inputBackend), inputBackend.preference],
  ] as const
  for (const [key, stored, applied] of normalized) {
    if (stored !== applied) {
      reportBreadcrumb(`[linux/settings] ${key} stored=${stored} view=${applied} display=${displayMode}`, 'debug')
    }
  }

  return {
    platform: 'linux',
    nativeWayland,
    displayMode,
    savedDisplayMode,
    windowing: {
      preference: toLinuxWindowingMode(windowing.preference),
      resolved: windowing.resolved,
      layerShellAvailable: layerShell.available,
      ...(layerShell.reasonKey ? { layerShellReasonKey: layerShell.reasonKey } : {}),
      ...(layerShell.backendId ? { nativeOverlayBackendId: layerShell.backendId } : {}),
    },
    shortcuts: {
      preference: toLinuxShortcutBackend(shortcuts.preference),
      resolved: shortcuts.resolved,
    },
    clipboard: {
      preference: toLinuxClipboardBackend(clipboard.preference),
      resolved: clipboard.resolved,
    },
    input: { preference: toLinuxInputBackend(inputBackend.preference), resolved: inputBackend.resolved },
  }
}
