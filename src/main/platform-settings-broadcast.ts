import { onLinuxGameDisplayModeStatus, onRecentWindowHintsChange } from '@scalpel/platform'
import { IPC_CHANNELS } from '@shared/contracts/ipc'
import { broadcastToWindows } from './window-broadcast'

/** Tell every renderer to refetch the platform settings snapshot. */
export function notifyPlatformSettings(): void {
  broadcastToWindows(IPC_CHANNELS.SETTINGS.PLATFORM_UPDATED_EVENT)
}

/** Bridge live platform state to the renderers. The settings view is otherwise
 *  event-free: it refreshes on mount, on setting updates, and on these pushes,
 *  instead of polling every few seconds. */
export function installPlatformSettingsBroadcast(): () => void {
  const offGameMode = onLinuxGameDisplayModeStatus(notifyPlatformSettings)
  const offRecentWindows = onRecentWindowHintsChange(notifyPlatformSettings)
  return () => {
    offGameMode()
    offRecentWindows()
  }
}
