import type { BrowserWindow } from 'electron'
import { IPC_CHANNELS } from '@shared/contracts/ipc'

/**
 * Forwards a layer surface's keyboard focus to its renderer.
 *
 * Offscreen windows report `document.hasFocus() === false` and Blink suppresses
 * focus/blur events, so the preload cannot tell when the surface owns the
 * keyboard. electron-overlay-window emits these `focus`/`blur` events on the
 * BrowserWindow when the compositor moves seat keyboard focus into or out of a
 * layer surface, which is the signal the page is missing.
 */
export function forwardLayerKeyboardFocus(win: BrowserWindow): void {
  const send = (focused: boolean): void => {
    if (win.isDestroyed()) return
    win.webContents.send(IPC_CHANNELS.OVERLAY.KEYBOARD_FOCUS_EVENT, focused)
  }
  win.on('focus', () => send(true))
  win.on('blur', () => send(false))
  // Focus changes before the page loads would otherwise be lost.
  win.webContents.on('did-finish-load', () => send(win.isFocused()))
}
