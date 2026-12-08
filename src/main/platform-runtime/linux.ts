import * as linux from '@scalpel/platform/linux'
import type { MainPlatformApi } from '../platform-runtime'
import { trackLinuxBounds } from './linux-bounds'

// The Linux barrel is the source; this asserts it still satisfies the host
// contract shared with the neutral stub.
const api: Omit<MainPlatformApi, 'trackOverlayBounds'> = linux
// Same compile-time parity check as the platform hooks above.
const trackOverlayBounds: MainPlatformApi['trackOverlayBounds'] = trackLinuxBounds

export { trackOverlayBounds }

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
} = api
