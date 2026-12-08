import type { BrowserWindow } from 'electron'
import { OverlayController } from 'electron-overlay-window'
import type { OverlayWindowSupport } from '../../../overlay-window-backend'
import type { WindowTracker } from '../../../types'
import { reportLinuxGameDisplayMode } from '../game-display-mode'
import type { X11OverlayIntegration } from '../layer-shell/adapter'
import { activeWindowHandoff } from './active-window'
import { x11ScreenDip } from './dip'
import { linkX11Transient } from './transient'

type TrackerOverrides = Pick<WindowTracker, 'attach' | 'setTargetTitles' | 'activateOverlay' | 'focusTarget'>

/** Native X11 focus requests followed by the `_NET_ACTIVE_WINDOW` handoff that
 *  lets the overlay take clicks from a fullscreen Wine game. */
function x11FocusHandoff(): TrackerOverrides {
  const handoff = activeWindowHandoff()
  let overlay = 0
  let gameTitles: string[] = []
  return {
    attach: (win, titles) => {
      overlay = win.getNativeWindowHandle().readUInt32LE(0)
      gameTitles = titles
      OverlayController.attachByTitles(win, titles)
    },
    setTargetTitles: (titles) => {
      gameTitles = titles
      OverlayController.setTargetTitles(titles)
    },
    activateOverlay: () => {
      OverlayController.activateOverlay()
      try {
        if (overlay) handoff.toOverlay(overlay, gameTitles)
      } catch {
        // Keep the native focus request if the X11 binding is unavailable.
      }
    },
    focusTarget: () => {
      OverlayController.focusTarget()
      try {
        handoff.toGame()
      } catch {
        // Keep the native focus request if the X11 binding is unavailable.
      }
    },
  }
}

/** X11/XWayland support for the shared overlay backend. The native X11 tracker
 *  only sees X11/XWayland game windows, so an attach is a reliable
 *  "game mode=x11" signal; `x11Overlay` adds optional compositor decorations. */
export function x11OverlaySupport(x11Overlay?: X11OverlayIntegration): OverlayWindowSupport {
  return {
    screenDip: x11ScreenDip,
    tracker: x11FocusHandoff(),
    adoptOverlay: (win: BrowserWindow) => {
      if (!x11Overlay) return
      // The native window can only be styled after the compositor maps it.
      win.on('show', () => {
        try {
          x11Overlay.prepare(win)
        } catch {
          // Decorations are best-effort and must never stop the overlay.
        }
      })
    },
    beforeOverlayShow: (win, gameTitle) => {
      try {
        linkX11Transient(win.getNativeWindowHandle(), gameTitle)
      } catch {
        // Keep the overlay usable if the native X11 backend is unavailable.
      }
    },
    onTrackerCreated: (tracker) => {
      // Report here in the platform package; app code stays backend-agnostic
      // and the state module dedupes it.
      tracker.events.on('attach', () => reportLinuxGameDisplayMode('x11', 'x11-geometry'))
    },
  }
}
