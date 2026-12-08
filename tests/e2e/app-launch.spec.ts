import { expect, test } from '@playwright/test'
import { launchScalpelE2E } from './helpers/electron'

test('launches the app window with preload API available', async () => {
  const scalpel = await launchScalpelE2E()
  try {
    await expect(scalpel.window.locator('body')).toBeVisible()
    await expect.poll(() => scalpel.window.evaluate(() => typeof window.api?.getSettings)).toBe('function')
  } finally {
    await scalpel.cleanup()
  }
})

test('clamps off-screen saved position on startup when onboarding completed', async () => {
  const scalpel = await launchScalpelE2E({
    seedConfig: {
      onboardingCompleted: true,
      startInTray: false,
      appWindowPosition: { x: 99999, y: 99999 },
    },
  })
  try {
    const page = scalpel.window
    await expect(page.locator('body')).toBeVisible()
    await expect.poll(() => page.evaluate(() => typeof window.api?.getSettings)).toBe('function')

    const state = await scalpel.app.evaluate(({ BrowserWindow, screen }) => {
      const win = BrowserWindow.getAllWindows()[0]
      const b = win.getBounds()
      // The off-screen position is clamped to the *nearest* display, which is
      // not necessarily the primary one on a multi-monitor setup.
      const workAreas = screen.getAllDisplays().map((d) => d.workArea)
      return {
        visible: win.isVisible(),
        bounds: b,
        workAreas,
      }
    })

    expect(state.visible).toBe(true)
    expect(
      state.workAreas.some(
        (wa) =>
          state.bounds.x >= wa.x &&
          state.bounds.y >= wa.y &&
          state.bounds.x + state.bounds.width <= wa.x + wa.width &&
          state.bounds.y + state.bounds.height <= wa.y + wa.height,
      ),
    ).toBe(true)
  } finally {
    await scalpel.cleanup()
  }
})
