import type { PlatformSettingsView } from './common/platform-settings'
import type { PlatformSettingsInput } from './settings-view'
import type { Backend, BackendId, BackendServices, PlatformEnv } from './types'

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

/** Contract stub for `tsc`; concrete implementations provide the real view. */
export function settingsView(_input: PlatformSettingsInput = {}): PlatformSettingsView {
  return { available: false, sections: [] }
}
