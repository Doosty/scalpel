import type { PlatformSettingsView } from '../common/platform-settings'
import {
  boot as linuxBoot,
  createPlatformImplementation as createLinux,
  settingsView as linuxSettingsView,
} from '../linux/impl'
import { currentEnv as linuxCurrentEnv } from '../linux/select'
import {
  boot as macosBoot,
  createPlatformImplementation as createMacos,
  settingsView as macosSettingsView,
} from '../macos/impl'
import {
  boot as windowsBoot,
  createPlatformImplementation as createWindows,
  settingsView as windowsSettingsView,
} from '../ms-windows/impl'
import type { PlatformBoot, PlatformImplementation } from '../platform-impl'
import type { PlatformSettingsInput } from '../settings-view'
import type { PlatformEnv } from '../types'

/** Tests run on the host; Linux gets its compositor-aware env, others the
 *  neutral shape. */
export function currentEnv(): PlatformEnv {
  if (process.platform === 'linux') return linuxCurrentEnv()
  return { platform: process.platform, env: process.env, argv: process.argv }
}

function selectBoot(env: PlatformEnv): PlatformBoot {
  if (env.platform === 'win32') return windowsBoot
  if (env.platform === 'darwin') return macosBoot
  return linuxBoot
}

/** Vitest alias target: tests can exercise Linux, Windows and macOS behavior
 *  in one process. Production builds alias `#platform-impl` to one implementation. */
export const boot: PlatformBoot = {
  preparePlatformLaunch: (env, saved) => selectBoot(env).preparePlatformLaunch(env, saved),
  restartPlatformArgs: (env, saved) => selectBoot(env).restartPlatformArgs(env, saved),
  applyPlatformDefaults: (env) => selectBoot(env).applyPlatformDefaults(env),
  startPlatform: (env, preferences) => selectBoot(env).startPlatform(env, preferences),
  warmToolCaches: (env) => selectBoot(env).warmToolCaches(env),
  applyPlatformPreference: (id, value, env) => selectBoot(env).applyPlatformPreference(id, value, env),
  startNativeWaylandSupport: (env, preferences) => selectBoot(env).startNativeWaylandSupport(env, preferences),
}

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
