import type { PlatformSettingsView } from '../common/platform-settings'
import { createPlatformImplementation as createLinux, settingsView as linuxSettingsView } from '../linux/impl'
import { createPlatformImplementation as createMacos, settingsView as macosSettingsView } from '../macos/impl'
import { createPlatformImplementation as createWindows, settingsView as windowsSettingsView } from '../ms-windows/impl'
import type { PlatformImplementation } from '../platform-impl'
import { currentEnv } from '../select'
import type { PlatformSettingsInput } from '../settings-view'
import type { PlatformEnv } from '../types'

/** Vitest alias target: tests can exercise Linux, Windows and macOS behavior
 *  in one process. Production builds alias `#platform-impl` to one implementation. */
export function createPlatformImplementation(env: PlatformEnv): PlatformImplementation {
  if (env.platform === 'win32') return createWindows(env)
  if (env.platform === 'darwin') return createMacos(env)
  return createLinux(env)
}

export function settingsView(input: PlatformSettingsInput = {}): PlatformSettingsView {
  const env = input.env ?? currentEnv()
  if (env.platform === 'win32') return windowsSettingsView(input)
  if (env.platform === 'darwin') return macosSettingsView(input)
  return linuxSettingsView(input)
}
