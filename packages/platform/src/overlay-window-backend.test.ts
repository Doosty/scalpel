import type { BrowserWindow } from 'electron'
import { beforeEach, expect, it, vi } from 'vitest'
import type { X11OverlayIntegration } from './linux/common/layer-shell/adapter'
import { __resetLinuxGameDisplayModeForTests, getLinuxGameDisplayModeStatus } from './linux/common/game-display-mode'

const mock = vi.hoisted(() => ({
  display: vi.fn(),
  rect: vi.fn(),
  link: vi.fn(),
  capture: vi.fn(),
  on: vi.fn(),
  toOverlay: vi.fn(),
  toGame: vi.fn(),
  activateOverlay: vi.fn(),
  focusTarget: vi.fn(),
  setTargetTitles: vi.fn(),
}))
vi.mock('electron-overlay-window', () => ({
  OVERLAY_WINDOW_OPTS: { transparent: true },
  OverlayController: {
    targetBounds: { x: 3840, y: 0, width: 3840, height: 2160 },
    events: { on: mock.on },
    attachByTitles: vi.fn(),
    setTargetTitles: mock.setTargetTitles,
    activateOverlay: mock.activateOverlay,
    focusTarget: mock.focusTarget,
  },
}))
// X11 computes DIP from the display scale factor; Windows uses Electron's API.
vi.mock('electron', () => ({
  screen: { getDisplayNearestPoint: mock.display, screenToDipRect: mock.rect },
}))
vi.mock('./linux/common/x11-xwayland/transient', () => ({ linkX11Transient: mock.link }))
vi.mock('./linux/common/x11-xwayland/active-window', () => ({
  activeWindowHandoff: () => ({ toOverlay: mock.toOverlay, toGame: mock.toGame }),
}))
vi.mock('./common/electron-capture', () => ({ captureElectronGame: mock.capture }))
import { x11OverlaySupport } from './linux/common/x11-xwayland/overlay-support'
import { windowsOverlaySupport } from './ms-windows/overlay-support'
import { createOverlayWindowBackend } from './overlay-window-backend'

const handle = Buffer.from([1, 0, 0, 0])
const win = { getNativeWindowHandle: () => handle } as unknown as BrowserWindow

beforeEach(() => {
  vi.clearAllMocks()
  __resetLinuxGameDisplayModeForTests()
})

it('converts an X11 rectangle without a Windows-only API', () => {
  mock.display.mockReturnValue({ scaleFactor: 2 })
  expect(createOverlayWindowBackend(x11OverlaySupport()).windowTracker.gameBounds()).toEqual({
    x: 1920,
    y: 0,
    width: 1920,
    height: 1080,
  })
  expect(mock.display).toHaveBeenLastCalledWith({ x: 3840, y: 0 })
})

it('preserves unscaled Linux bounds without DIP conversion APIs', () => {
  mock.display.mockReturnValue({ scaleFactor: 1 })
  expect(createOverlayWindowBackend(x11OverlaySupport()).windowTracker.gameBounds()).toEqual({
    x: 3840,
    y: 0,
    width: 3840,
    height: 2160,
  })
})

it('uses Electron conversion on Windows instead of the X11 scale factor', () => {
  mock.rect.mockReturnValue({ x: 3840, y: 0, width: 1920, height: 1080 })
  expect(createOverlayWindowBackend(windowsOverlaySupport).windowTracker.gameBounds()).toEqual({
    x: 3840,
    y: 0,
    width: 1920,
    height: 1080,
  })
  expect(mock.rect).toHaveBeenCalledWith(null, { x: 3840, y: 0, width: 3840, height: 2160 })
})

it('links an X11 overlay to the current game but no other native overlay', () => {
  createOverlayWindowBackend(x11OverlaySupport()).windowTracker.beforeOverlayShow(win, 'Path of Exile 2')
  expect(mock.link).toHaveBeenCalledWith(handle, 'Path of Exile 2')
  mock.link.mockClear()
  createOverlayWindowBackend(windowsOverlaySupport).windowTracker.beforeOverlayShow(win, 'Path of Exile 2')
  expect(mock.link).not.toHaveBeenCalled()
})

it('lets the desktop adapter style mapped X11 overlay windows', () => {
  const on = vi.fn()
  const x11Overlay: X11OverlayIntegration = { prepare: vi.fn() }
  const target = { on } as unknown as BrowserWindow
  createOverlayWindowBackend(x11OverlaySupport(x11Overlay)).windowTracker.adoptOverlay(target)
  const show = on.mock.calls.find(([event]) => event === 'show')?.[1] as (() => void) | undefined
  expect(show).toBeTypeOf('function')
  show?.()
  expect(x11Overlay.prepare).toHaveBeenCalledWith(target)

  on.mockClear()
  createOverlayWindowBackend(windowsOverlaySupport).windowTracker.adoptOverlay(target)
  expect(on).not.toHaveBeenCalled()
})

it('keeps the overlay usable when native binding fails', () => {
  mock.link.mockImplementation(() => {
    throw new Error('libxcb unavailable')
  })
  expect(() =>
    createOverlayWindowBackend(x11OverlaySupport()).windowTracker.beforeOverlayShow(win, 'Path of Exile 2'),
  ).not.toThrow()
})

it('hands the X11 active window to the attached overlay and back', () => {
  const { windowTracker } = createOverlayWindowBackend(x11OverlaySupport())
  windowTracker.attach(win, ['Path of Exile'])
  windowTracker.activateOverlay()
  expect(mock.activateOverlay).toHaveBeenCalled()
  expect(mock.toOverlay).toHaveBeenCalledWith(1, ['Path of Exile'])
  windowTracker.focusTarget()
  expect(mock.focusTarget).toHaveBeenCalled()
  expect(mock.toGame).toHaveBeenCalled()
})

it('hands off from the game the tracker was retargeted to', () => {
  const { windowTracker } = createOverlayWindowBackend(x11OverlaySupport())
  windowTracker.attach(win, ['Path of Exile'])
  windowTracker.setTargetTitles(['Path of Exile 2'])
  windowTracker.activateOverlay()
  expect(mock.setTargetTitles).toHaveBeenCalledWith(['Path of Exile 2'])
  expect(mock.toOverlay).toHaveBeenCalledWith(1, ['Path of Exile 2'])
})

it('keeps native focus requests when the X11 binding fails', () => {
  mock.toOverlay.mockImplementationOnce(() => {
    throw new Error('libxcb unavailable')
  })
  const { windowTracker } = createOverlayWindowBackend(x11OverlaySupport())
  windowTracker.attach(win, ['Path of Exile'])
  expect(() => windowTracker.activateOverlay()).not.toThrow()
  expect(mock.activateOverlay).toHaveBeenCalled()
})

it('leaves the Windows overlay focus to the native tracker', () => {
  const { windowTracker } = createOverlayWindowBackend(windowsOverlaySupport)
  windowTracker.attach(win, ['Path of Exile'])
  windowTracker.activateOverlay()
  windowTracker.focusTarget()
  expect(mock.toOverlay).not.toHaveBeenCalled()
  expect(mock.toGame).not.toHaveBeenCalled()
})

it('leaves overlay window options to the native tracker', () => {
  expect(createOverlayWindowBackend(x11OverlaySupport()).windowTracker.overlayWindowOptions()).toEqual({
    transparent: true,
  })
})

it('captures through Electron, keeping the caller options', async () => {
  await createOverlayWindowBackend(windowsOverlaySupport).capture.captureGame({ skipFocusGate: true })
  expect(mock.capture).toHaveBeenCalledWith(
    { skipFocusGate: true },
    expect.objectContaining({ point: expect.any(Function) }),
  )
})

it('reports the X11 game mode on attach only for the native X11 backend', () => {
  createOverlayWindowBackend(x11OverlaySupport())
  const attach = mock.on.mock.calls.find(([event]) => event === 'attach')?.[1] as (() => void) | undefined
  expect(typeof attach).toBe('function')
  attach?.()
  expect(getLinuxGameDisplayModeStatus()).toMatchObject({ detected: 'x11', source: 'x11-geometry' })

  __resetLinuxGameDisplayModeForTests()
  mock.on.mockClear()
  createOverlayWindowBackend(windowsOverlaySupport)
  expect(mock.on).not.toHaveBeenCalled()
})
