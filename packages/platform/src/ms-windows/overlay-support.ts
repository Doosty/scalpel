import type { OverlayWindowSupport } from '../overlay-window-backend'
import { warpWindowsCursorTo } from './cursor'
import { windowsScreenDip } from './dip'

/** Windows overlay support: Electron's own DIP conversion plus the OS pointer
 *  warp used by item-reading actions. */
export const windowsOverlaySupport: OverlayWindowSupport = {
  screenDip: windowsScreenDip,
  warpCursor: (point) => warpWindowsCursorTo(point),
}
