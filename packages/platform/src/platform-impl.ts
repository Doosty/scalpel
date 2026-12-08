import type { PlatformSettingId, PlatformSettingsView } from './common/platform-settings'
import type { PlatformSettingsInput } from './settings-view'
import type { Backend, BackendId, BackendServices, PlatformEnv } from './types'

export type PlatformPreferences = Partial<Record<PlatformSettingId, unknown>>

export interface PlatformBoot {
  preparePlatformLaunch(env: PlatformEnv, savedDisplayMode?: unknown): string[] | null
  restartPlatformArgs(env: PlatformEnv, savedDisplayMode?: unknown): string[]
  applyPlatformDefaults(env: PlatformEnv): void
  startPlatform(env: PlatformEnv, preferences: PlatformPreferences): void
  warmToolCaches(env: PlatformEnv): Promise<void>
  applyPlatformPreference(id: PlatformSettingId, value: unknown, env: PlatformEnv): void
  startNativeWaylandSupport(env: PlatformEnv, preferences: PlatformPreferences): void
}

/** OS-specific construction selected at build time (see `#platform-impl` in
 *  electron-vite/vitest/tsconfig). The rest of the package only sees this API. */
export interface PlatformImplementation {
  /** Services shared by every backend in this process. */
  readonly services: BackendServices
  /** Selects the backend on first use. */
  selectBackend(): { id: BackendId; backend: Backend }
  /** Windows-only admin check; false everywhere else. */
  isElevated(): boolean
}

/** Contract stub for `tsc`. The build alias replaces this module with the
 *  target implementation; reaching this at runtime means the alias is missing. */
export function createPlatformImplementation(_env: PlatformEnv): PlatformImplementation {
  throw new Error('platform implementation was not selected at build time')
}

/** Contract stub for `tsc`; the Linux implementation adds runtime compositor
 *  detection to this env, other OSes return the neutral shape. */
export function currentEnv(): PlatformEnv {
  return { platform: process.platform, env: process.env, argv: process.argv }
}

/** Contract stub for `tsc`; concrete implementations provide the real view. */
export function settingsView(_input: PlatformSettingsInput = {}): PlatformSettingsView {
  return { available: false, sections: [] }
}

/** Contract stub for `tsc`; concrete implementations provide the boot hooks. */
export const boot: PlatformBoot = {
  preparePlatformLaunch: () => null,
  restartPlatformArgs: (env) => env.argv.slice(1),
  applyPlatformDefaults: () => {},
  startPlatform: () => {},
  warmToolCaches: () => Promise.resolve(),
  applyPlatformPreference: () => {},
  startNativeWaylandSupport: () => {},
}
