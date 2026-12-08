import type { PlatformSettingId } from './common/platform-settings'
import type { PlatformPreferences } from './platform-impl'
import { boot } from '#platform-impl'
import { currentEnv } from './select'
import type { PlatformEnv } from './types'

export type { PlatformPreferences } from './platform-impl'

/** The OS implementation owns the boot policy; these keep the host-facing
 *  signatures stable and default the environment. */
export function preparePlatformLaunch(env: PlatformEnv = currentEnv(), savedDisplayMode?: unknown): string[] | null {
  return boot.preparePlatformLaunch(env, savedDisplayMode)
}

export function restartPlatformArgs(env: PlatformEnv, savedDisplayMode?: unknown): string[] {
  return boot.restartPlatformArgs(env, savedDisplayMode)
}

export function applyPlatformDefaults(env: PlatformEnv = currentEnv()): void {
  boot.applyPlatformDefaults(env)
}

export function startPlatform(env: PlatformEnv, preferences: PlatformPreferences): void {
  boot.startPlatform(env, preferences)
}

export function warmLinuxToolCaches(env: PlatformEnv = currentEnv()): Promise<void> {
  return boot.warmToolCaches(env)
}

export function applyPlatformPreference(id: PlatformSettingId, value: unknown, env: PlatformEnv = currentEnv()): void {
  boot.applyPlatformPreference(id, value, env)
}

export function startNativeWaylandSupport(env: PlatformEnv = currentEnv(), options: PlatformPreferences = {}): void {
  boot.startNativeWaylandSupport(env, options)
}
