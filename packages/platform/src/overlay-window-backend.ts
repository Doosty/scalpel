import { type BrowserWindow, type Point, screen } from 'electron'
import { OVERLAY_WINDOW_OPTS, OverlayController } from 'electron-overlay-window'
import { controllerTracker } from './common/controller'
import { captureElectronGame } from './common/electron-capture'
import { electronGameWindowSource } from './common/electron-window-source'
import type { ScreenDip } from './common/screen-dip'
import type { Backend, WindowTracker } from './types'

/** Tracker methods a backend may replace. */
type TrackerOverrides = Pick<WindowTracker, 'attach' | 'setTargetTitles' | 'activateOverlay' | 'focusTarget'>

/** OS-specific details for the shared Electron-capture overlay backend. Every
 *  member is optional except the coordinate conversion: an OS that needs no
 *  extra behaviour (macOS) passes only `screenDip`. Linux supplies the X11
 *  focus handoff and compositor hooks from `linux/common/x11-xwayland`. */
export interface OverlayWindowSupport {
  /** Converts the native tracker's screen coordinates into Electron DIP. */
  readonly screenDip: ScreenDip
  /** Moves the OS pointer to a DIP point; omitted where unsupported. */
  readonly warpCursor?: (point: Point) => void
  /** Replaces tracker methods, e.g. X11 focus handoff. */
  readonly tracker?: Partial<TrackerOverrides>
  /** Styles an overlay window the first time the compositor maps it. */
  readonly adoptOverlay?: (win: BrowserWindow) => void
  /** Links the overlay to the game right before it is shown. */
  readonly beforeOverlayShow?: (win: BrowserWindow, gameTitle: string) => void
  /** Observes the finished tracker (attaching event listeners). */
  readonly onTrackerCreated?: (tracker: WindowTracker) => void
}

/** electron-overlay-window's native tracker with Electron capture. All OS
 *  differences arrive through `support`, so this shared backend imports no
 *  OS-specific module. */
export function createOverlayWindowBackend(support: OverlayWindowSupport): Backend {
  const dip = support.screenDip

  const windowTracker = controllerTracker({
    gameBounds: (win: BrowserWindow | null = null) => {
      const tb = OverlayController.targetBounds
      if (!tb || tb.width <= 0 || tb.height <= 0) return null
      return dip.rect(tb, win)
    },
    attach: (win, titles) => OverlayController.attachByTitles(win, titles),
    focusOverlay: (win) => win.focus(),
    inputAllowed: () => true,
    overlayWindowOptions: () => ({ ...OVERLAY_WINDOW_OPTS }),
    adoptOverlay: (win) => support.adoptOverlay?.(win),
    beforeOverlayShow: (win, gameTitle) => support.beforeOverlayShow?.(win, gameTitle),
    ...support.tracker,
  })
  support.onTrackerCreated?.(windowTracker)

  return {
    traits: { compositorFocus: false },
    capture: {
      captureGame: (opts) => captureElectronGame(opts, dip),
      gameWindowSource: electronGameWindowSource,
    },
    cursor: {
      screenPoint: () => screen.getCursorScreenPoint(),
      trackerPoint: () => null,
      warpTo: (point) => support.warpCursor?.(point),
    },
    windowTracker,
  }
}
