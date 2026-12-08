import * as linux from '@scalpel/platform/linux'
import type { MainPlatformApi } from '../platform-runtime'

// The Linux barrel is the source; this asserts it still satisfies the host
// contract shared with the neutral stub.
const api: MainPlatformApi = linux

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
