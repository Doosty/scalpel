import type { BrowserWindow } from 'electron'
import type * as LinuxApi from '@scalpel/platform/linux'

/** Linux-only runtime facts the host consults (game mode, Wayland focus,
 *  resolved backends). The Linux build aliases `#main-platform` to the real
 *  module; every other target gets the neutral answers below, which match what
 *  the Linux functions already return off Linux. */
export type MainPlatformApi = Pick<
  typeof LinuxApi,
  | 'overlayBoundsAreLogical'
  | 'detectPlatformGameMode'
  | 'getLinuxGameDisplayModeStatus'
  | 'onLinuxGameDisplayModeStatus'
  | 'isNativeWayland'
  | 'isWaylandGameFocused'
  | 'readWaylandGameFocus'
  | 'onWaylandGameFocusChange'
  | 'readRecentWindowHints'
  | 'onRecentWindowHintsChange'
  | 'getLinuxDesktop'
  | 'resolveLinuxEffectiveBackendsSnapshot'
> & {
  /** Linux has move/resize events but no completion events; debounce and
   *  persist once the gesture settles. A no-op everywhere else. */
  trackOverlayBounds(win: BrowserWindow, isProgrammatic: () => boolean, persist: () => void): void
}

const api: MainPlatformApi = {
  overlayBoundsAreLogical: () => false,
  detectPlatformGameMode: () => null,
  getLinuxGameDisplayModeStatus: () => ({ mode: null, detected: null, source: null, override: 'auto' }),
  onLinuxGameDisplayModeStatus: () => () => {},
  isNativeWayland: () => false,
  isWaylandGameFocused: () => false,
  readWaylandGameFocus: () => null,
  onWaylandGameFocusChange: () => () => {},
  readRecentWindowHints: () => [],
  onRecentWindowHintsChange: () => () => {},
  getLinuxDesktop: () => 'auto',
  resolveLinuxEffectiveBackendsSnapshot: () => null,
  trackOverlayBounds: () => {},
}

export const {
  overlayBoundsAreLogical,
  detectPlatformGameMode,
  getLinuxGameDisplayModeStatus,
  onLinuxGameDisplayModeStatus,
  isNativeWayland,
  isWaylandGameFocused,
  readWaylandGameFocus,
  onWaylandGameFocusChange,
  readRecentWindowHints,
  onRecentWindowHintsChange,
  getLinuxDesktop,
  resolveLinuxEffectiveBackendsSnapshot,
  trackOverlayBounds,
} = api
