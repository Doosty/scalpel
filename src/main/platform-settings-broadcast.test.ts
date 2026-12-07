import { describe, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({
  broadcastToWindows: vi.fn(),
  offGameMode: vi.fn(),
  offRecentWindows: vi.fn(),
  gameMode: null as (() => void) | null,
  recentWindows: null as (() => void) | null,
}))

vi.mock('./window-broadcast', () => ({ broadcastToWindows: mock.broadcastToWindows }))
vi.mock('@scalpel/platform', () => ({
  onLinuxGameDisplayModeStatus: (listener: () => void) => {
    mock.gameMode = listener
    return mock.offGameMode
  },
  onRecentWindowHintsChange: (listener: () => void) => {
    mock.recentWindows = listener
    return mock.offRecentWindows
  },
}))

import { installPlatformSettingsBroadcast } from './platform-settings-broadcast'

describe('installPlatformSettingsBroadcast', () => {
  it('pushes an invalidation for each live platform change', () => {
    const uninstall = installPlatformSettingsBroadcast()

    mock.gameMode?.()
    mock.recentWindows?.()
    expect(mock.broadcastToWindows).toHaveBeenCalledTimes(2)
    expect(mock.broadcastToWindows).toHaveBeenCalledWith('platform-settings-updated')

    uninstall()
    expect(mock.offGameMode).toHaveBeenCalledOnce()
    expect(mock.offRecentWindows).toHaveBeenCalledOnce()
  })
})
