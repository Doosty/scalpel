import { afterEach, beforeEach, expect, it, vi } from 'vitest'
const mock = vi.hoisted(() => ({
  elevation: vi.fn(),
  overlayWindow: {
    warpTo: vi.fn(),
    capture: vi.fn(),
    compositorFocus: false,
    activateOverlay: vi.fn(),
    focusTarget: vi.fn(),
  },
  controller: { events: { on: vi.fn() }, targetHasFocus: true },
}))
vi.mock('node:child_process', () => ({ execFile: vi.fn(), execFileSync: vi.fn(), execSync: mock.elevation }))
vi.mock('electron-overlay-window', () => ({ OverlayController: mock.controller }))
// The test dispatcher imports the Linux implementation on every host; xcb
// imports koffi, which has no binary for this test's platform. Nothing here
// calls into X11.
vi.mock('koffi', () => ({ default: {} }))
vi.mock('./overlay-window-backend', () => ({
  createOverlayWindowBackend: () => ({
    traits: { compositorFocus: mock.overlayWindow.compositorFocus },
    cursor: { warpTo: mock.overlayWindow.warpTo },
    capture: { captureGame: mock.overlayWindow.capture },
    windowTracker: { activateOverlay: mock.overlayWindow.activateOverlay, focusTarget: mock.overlayWindow.focusTarget },
  }),
}))

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  mock.elevation.mockReset()
  vi.stubGlobal('process', { ...process, platform: 'linux' })
  vi.stubEnv('HYPRLAND_INSTANCE_SIGNATURE', 'test')
  // Keep compositor probing off the host session.
  vi.stubEnv('XDG_RUNTIME_DIR', '')
  vi.stubEnv('WAYLAND_DISPLAY', '')
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it('defers backend selection until a backend member is first used', async () => {
  const { platform } = await import('./platform')
  const { cursor, traits } = platform()
  expect(mock.overlayWindow.warpTo).not.toHaveBeenCalled()
  cursor.warpTo({ x: 1, y: 2 })
  expect(mock.overlayWindow.warpTo).toHaveBeenCalledWith({ x: 1, y: 2 })
  expect(traits.compositorFocus).toBe(false)
  expect(platform().id).toBe('x11')
})

it('leaves a Hyprland session to the layer-shell backend registered at boot', async () => {
  const { platform } = await import('./platform')
  platform().cursor.warpTo({ x: 1, y: 2 })
  // No native overlay was registered in this process, so the generic X11
  // overlay remains the fallback. Hyprland itself no longer owns a backend.
  expect(mock.overlayWindow.warpTo).toHaveBeenCalledWith({ x: 1, y: 2 })
  expect(platform().id).toBe('x11')
})

it('subscribes to game window events and reads target focus without selecting a backend', async () => {
  const { platform } = await import('./platform')
  const listener = () => {}
  platform().windowTracker.events.on('focus', listener)
  expect(mock.controller.events.on).toHaveBeenCalledWith('focus', listener)
  expect(platform().windowTracker.targetHasFocus).toBe(true)
  expect(mock.overlayWindow.warpTo).not.toHaveBeenCalled()
})

it('routes capture with its options to the selected backend', async () => {
  const { platform } = await import('./platform')
  await platform().capture.captureGame({ skipFocusGate: true })
  expect(mock.overlayWindow.capture).toHaveBeenCalledWith({ skipFocusGate: true })
})

it.each(['linux', 'darwin'])('never starts the Windows admin check on %s', async (os) => {
  vi.stubGlobal('process', { ...process, platform: os })
  const { platform } = await import('./platform')
  expect(platform().isElevated()).toBe(false)
  expect(mock.elevation).not.toHaveBeenCalled()
})

it('routes elevation to the Windows implementation only on Windows', async () => {
  vi.stubGlobal('process', { ...process, platform: 'win32' })
  mock.elevation.mockReturnValue(Buffer.from(''))
  const { platform } = await import('./platform')
  expect(platform().isElevated()).toBe(true)
  expect(mock.elevation).toHaveBeenCalledWith('net session', { stdio: 'ignore' })
})

it('routes focus handoffs through the selected backend', async () => {
  vi.stubEnv('HYPRLAND_INSTANCE_SIGNATURE', '')
  const { platform } = await import('./platform')
  platform().windowTracker.activateOverlay()
  platform().windowTracker.focusTarget()
  expect(mock.overlayWindow.activateOverlay).toHaveBeenCalledOnce()
  expect(mock.overlayWindow.focusTarget).toHaveBeenCalledOnce()
})
