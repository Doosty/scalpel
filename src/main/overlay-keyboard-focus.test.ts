import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { IPC_CHANNELS } from '@shared/contracts/ipc'
import { forwardLayerKeyboardFocus } from './overlay-keyboard-focus'

interface FakeWindow {
  win: BrowserWindow
  send: ReturnType<typeof vi.fn>
  isFocused: ReturnType<typeof vi.fn>
  isDestroyed: ReturnType<typeof vi.fn>
}

function fakeWindow(): FakeWindow {
  const webContents = Object.assign(new EventEmitter(), { send: vi.fn() })
  const isFocused = vi.fn(() => false)
  const isDestroyed = vi.fn(() => false)
  const win = Object.assign(new EventEmitter(), { webContents, isFocused, isDestroyed })
  return { win: win as unknown as BrowserWindow, send: webContents.send, isFocused, isDestroyed }
}

describe('forwardLayerKeyboardFocus', () => {
  it('sends focus and blur to the renderer', () => {
    const { win, send } = fakeWindow()
    forwardLayerKeyboardFocus(win)

    win.emit('focus')
    win.emit('blur')

    expect(send).toHaveBeenNthCalledWith(1, IPC_CHANNELS.OVERLAY.KEYBOARD_FOCUS_EVENT, true)
    expect(send).toHaveBeenNthCalledWith(2, IPC_CHANNELS.OVERLAY.KEYBOARD_FOCUS_EVENT, false)
  })

  it('reports the current state once the page has loaded', () => {
    const { win, send, isFocused } = fakeWindow()
    isFocused.mockReturnValue(true)
    forwardLayerKeyboardFocus(win)

    ;(win.webContents as unknown as EventEmitter).emit('did-finish-load')

    expect(send).toHaveBeenCalledWith(IPC_CHANNELS.OVERLAY.KEYBOARD_FOCUS_EVENT, true)
  })

  it('does not send to a destroyed window', () => {
    const { win, send, isDestroyed } = fakeWindow()
    isDestroyed.mockReturnValue(true)
    forwardLayerKeyboardFocus(win)

    win.emit('focus')

    expect(send).not.toHaveBeenCalled()
  })
})
