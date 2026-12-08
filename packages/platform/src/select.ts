import type { BackendId, PlatformEnv } from './types'

export type OperatingSystem = 'windows' | 'macos' | 'linux' | 'unknown'

/** The running process. Compositor probing is Linux-only and lives in
 *  `linux/select`; this neutral env is enough for OS routing and is the shape
 *  non-Linux builds use. */
export function currentEnv(): PlatformEnv {
  return {
    platform: process.platform,
    env: process.env,
    argv: process.argv,
  }
}

export function detectOperatingSystem(env: PlatformEnv): OperatingSystem {
  if (env.platform === 'win32') return 'windows'
  if (env.platform === 'darwin') return 'macos'
  if (env.platform === 'linux') return 'linux'
  return 'unknown'
}

/** Picks the backend for this process. Desktop-specific backends register
 *  during boot; this router only chooses the OS/overlay fallback. */
export function selectBackend(env: PlatformEnv): Exclude<BackendId, 'layer-shell' | 'kwin-layer-shell' | 'window'> {
  const os = detectOperatingSystem(env)
  if (os === 'windows') return 'windows'
  if (os === 'macos') return 'macos'
  if (os !== 'linux') return 'x11'
  return 'x11'
}
