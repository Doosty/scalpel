import { onLinuxGameDisplayModeStatus, onRecentWindowHintsChange } from '@scalpel/platform'
import { IPC_CHANNELS } from '@shared/contracts/ipc'
import { broadcastToWindows } from './window-broadcast'

/** Bridge live platform state to the renderers. The settings view is otherwise
 *  event-free: it refreshes on mount, on setting updates, and on these pushes,
 *  instead of polling every few seconds. */
export function installPlatformSettingsBroadcast(): () => void {
  const notify = (): void => broadcastToWindows(IPC_CHANNELS.SETTINGS.PLATFORM_UPDATED_EVENT)
  const offGameMode = onLinuxGameDisplayModeStatus(notify)
  const offRecentWindows = onRecentWindowHintsChange(notify)
  return () => {
    offGameMode()
    offRecentWindows()
  }
}
