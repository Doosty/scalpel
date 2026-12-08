import type Store from 'electron-store'
import type { PlatformSettingsView } from '@shared/contracts/platform-settings'
import type { AppSettings } from '@shared/types'
import {
  PLATFORM_SETTING_IDS,
  type PlatformPreferences,
  type PlatformSettingId,
  currentEnv,
  getAllGameTitles,
  platformSettingsView,
} from '@scalpel/platform'
import { detectPlatformGameMode, getLinuxGameDisplayModeStatus } from '#main-platform'
import { recordMainBreadcrumb } from './diagnostics'

type SettingsReader = Pick<Store<AppSettings>, 'get'>

/** The Hyprland probe runs `hyprctl` synchronously, so the settings refresh
 *  (1s while the tab is open, 5s for banners) must not trigger it every time.
 *  The native tracker pushes a live answer; fall back to a short cache only
 *  before the game attaches. */
const GAME_MODE_PROBE_TTL_MS = 2_000
let gameModeProbe: { at: number; value: 'x11' | 'wayland' | null } | null = null

function detectedGameMode(): 'x11' | 'wayland' | null {
  const live = getLinuxGameDisplayModeStatus().detected
  if (live) return live

  const now = Date.now()
  if (gameModeProbe && now - gameModeProbe.at < GAME_MODE_PROBE_TTL_MS) return gameModeProbe.value

  const value = detectPlatformGameMode(getAllGameTitles())
  if (gameModeProbe?.value !== value) {
    recordMainBreadcrumb(`platform game mode probe=${value ?? 'unknown'}`, 'debug')
  }
  gameModeProbe = { at: now, value }
  return value
}

/** The only host-specific part: opaque descriptor ids mapped to neutral store keys. */
export const PLATFORM_SETTING_KEYS = {
  [PLATFORM_SETTING_IDS.displayMode]: 'platformDisplayMode',
  [PLATFORM_SETTING_IDS.gameDisplayMode]: 'platformGameDisplayMode',
  [PLATFORM_SETTING_IDS.desktopEnvironment]: 'platformDesktopEnvironment',
  [PLATFORM_SETTING_IDS.windowingMode]: 'platformWindowingMode',
  [PLATFORM_SETTING_IDS.inputBackend]: 'platformInputBackend',
  [PLATFORM_SETTING_IDS.clipboardBackend]: 'platformClipboardBackend',
  [PLATFORM_SETTING_IDS.shortcutBackend]: 'platformShortcutBackend',
} as const satisfies Readonly<Record<string, keyof AppSettings>>

const PLATFORM_SETTING_ID_BY_KEY: ReadonlyMap<keyof AppSettings, PlatformSettingId> = new Map(
  (Object.entries(PLATFORM_SETTING_KEYS) as Array<[PlatformSettingId, keyof AppSettings]>).map(([id, key]) => [
    key,
    id,
  ]),
)

/** The platform setting a store key persists, if any. Platform keys are written
 *  only through `SET_PLATFORM`, which checks the value against the live view. */
export function platformSettingIdForKey(key: keyof AppSettings): PlatformSettingId | undefined {
  return PLATFORM_SETTING_ID_BY_KEY.get(key)
}

export function isPlatformSettingKey(key: keyof AppSettings): boolean {
  return PLATFORM_SETTING_ID_BY_KEY.has(key)
}

/** Every saved platform preference, for `startPlatform`. */
export function readPlatformPreferences(store: SettingsReader): PlatformPreferences {
  return Object.fromEntries(Object.entries(PLATFORM_SETTING_KEYS).map(([id, key]) => [id, store.get(key)]))
}

export function readPlatformSettingsView(store: SettingsReader): PlatformSettingsView {
  return platformSettingsView({
    env: currentEnv(),
    displayMode: store.get('platformDisplayMode'),
    gameDisplayMode: store.get('platformGameDisplayMode'),
    desktopEnvironment: store.get('platformDesktopEnvironment'),
    windowingMode: store.get('platformWindowingMode'),
    inputBackend: store.get('platformInputBackend'),
    clipboardBackend: store.get('platformClipboardBackend'),
    shortcutBackend: store.get('platformShortcutBackend'),
    detectedGameMode: detectedGameMode(),
  })
}
