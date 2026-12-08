import { describe, expect, it } from 'vitest'
import * as linux from '@scalpel/platform/linux'
import * as neutral from './platform-runtime'

const platformDescriptor = Object.getOwnPropertyDescriptor(process, 'platform')

/** The neutral stubs are the Windows/macOS runtime. They must answer exactly
 *  what the Linux implementation answers when it runs off Linux, or the build
 *  split changes app behavior instead of only removing code. */
function onWindows<T>(fn: () => T): T {
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
  try {
    return fn()
  } finally {
    if (platformDescriptor) Object.defineProperty(process, 'platform', platformDescriptor)
  }
}

describe('neutral platform runtime', () => {
  it('matches what the Linux implementation returns off Linux', () => {
    const fromLinux = onWindows(() => ({
      overlayBoundsAreLogical: linux.overlayBoundsAreLogical(),
      detectPlatformGameMode: linux.detectPlatformGameMode(['Path of Exile']),
      gameDisplayModeStatus: linux.getLinuxGameDisplayModeStatus(),
      isNativeWayland: linux.isNativeWayland(),
      isWaylandGameFocused: linux.isWaylandGameFocused(),
      readWaylandGameFocus: linux.readWaylandGameFocus(),
      readRecentWindowHints: linux.readRecentWindowHints(),
      getLinuxDesktop: linux.getLinuxDesktop(),
      effectiveBackends: linux.resolveLinuxEffectiveBackendsSnapshot(),
    }))

    expect(fromLinux).toEqual({
      overlayBoundsAreLogical: neutral.overlayBoundsAreLogical(),
      detectPlatformGameMode: neutral.detectPlatformGameMode(['Path of Exile']),
      gameDisplayModeStatus: neutral.getLinuxGameDisplayModeStatus(),
      isNativeWayland: neutral.isNativeWayland(),
      isWaylandGameFocused: neutral.isWaylandGameFocused(),
      readWaylandGameFocus: neutral.readWaylandGameFocus(),
      readRecentWindowHints: neutral.readRecentWindowHints(),
      getLinuxDesktop: neutral.getLinuxDesktop(),
      effectiveBackends: neutral.resolveLinuxEffectiveBackendsSnapshot(),
    })
  })

  it('returns unsubscribe functions for both subscriptions', () => {
    const offGameMode = neutral.onLinuxGameDisplayModeStatus(() => {})
    const offRecentWindows = neutral.onRecentWindowHintsChange(() => {})
    expect(() => {
      offGameMode()
      offRecentWindows()
    }).not.toThrow()
  })
})
