/** Linux-only public API. The root barrel stays cross-OS; host code reaches
 *  this entrypoint through its own build-selected `#main-platform` module, so a
 *  Windows build never pulls this module graph. */
export { overlayBoundsAreLogical } from './common/native-overlay'
export {
  isWaylandGameFocused,
  onWaylandGameFocusChange,
  readRecentWindowHints,
  readWaylandGameFocus,
} from './common/wayland/focus'
export { isNativeWayland } from './common/display'
export { detectPlatformGameMode, type PlatformGameMode } from './game-mode'
export {
  getLinuxGameDisplayModeStatus,
  onLinuxGameDisplayModeStatus,
  type LinuxGameDisplayModeStatus,
} from './common/game-display-mode'
export { onRecentWindowHintsChange } from './common/wayland/focus-cache'
export type { WaylandGameFocus } from './common/wayland/focus'
export { getLinuxDesktop } from './common/desktop'
export { resolveLinuxEffectiveBackendsSnapshot, type LinuxEffectiveBackendsSnapshot } from './effective-backends'
