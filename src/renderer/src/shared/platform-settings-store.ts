import { useCallback, useSyncExternalStore } from 'react'
import type { PlatformSettingsPayload } from '@shared/contracts/platform-settings'

// One shared snapshot per renderer process: the window banner stack and the
// settings tab both read it. Main pushes an invalidation when platform state
// changes, so there is no polling timer.
let snapshot: PlatformSettingsPayload | null = null
let requestId = 0
let unsubscribeEvents: (() => void) | null = null
const listeners = new Set<() => void>()

function notify(): void {
  for (const listener of listeners) listener()
}

export async function refreshPlatformSettings(): Promise<void> {
  const current = ++requestId
  try {
    const next = await window.api.getPlatformSettings()
    if (current === requestId) snapshot = next
  } catch {
    // Keep the last good snapshot; a transient IPC failure should not flash the
    // restart and mismatch banners away.
  } finally {
    if (current === requestId) notify()
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (!unsubscribeEvents) {
    void refreshPlatformSettings()
    const offSettings = window.api.onSettingUpdated(() => void refreshPlatformSettings())
    const offPlatform = window.api.onPlatformSettingsUpdated(() => void refreshPlatformSettings())
    unsubscribeEvents = () => {
      offSettings()
      offPlatform()
    }
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      unsubscribeEvents?.()
      unsubscribeEvents = null
    }
  }
}

function getSnapshot(): PlatformSettingsPayload | null {
  return snapshot
}

export function usePlatformSettings(enabled = true): PlatformSettingsPayload | null {
  const subscribeEnabled = useCallback((listener: () => void) => (enabled ? subscribe(listener) : () => {}), [enabled])
  return useSyncExternalStore(subscribeEnabled, getSnapshot, getSnapshot)
}

/** Test-only reset so mocked bridges do not leak between rendered windows. */
export function resetPlatformSettingsStore(): void {
  requestId++
  snapshot = null
  unsubscribeEvents?.()
  unsubscribeEvents = null
  listeners.clear()
}
