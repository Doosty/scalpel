import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  __resetWaylandFocusCacheForTests,
  currentRecentWindowHints,
  currentWaylandGameFocus,
  onRecentWindowHintsChange,
  publishCompositorFocus,
  publishRecentWindow,
} from './focus-cache'

afterEach(() => __resetWaylandFocusCacheForTests())

describe('publishCompositorFocus', () => {
  it('accepts a KWin window through class/instance identity when the title is custom', () => {
    publishCompositorFocus({
      title: 'Custom window title',
      appId: null,
      className: 'pathofexile2.exe',
      instance: 'wine64-preloader',
      source: 'kde-kwin-script',
    })

    expect(currentWaylandGameFocus()).toMatchObject({
      game: true,
      variant: 2,
      source: 'kde-kwin-script',
    })
  })

  it('still rejects launcher identities', () => {
    publishCompositorFocus({
      title: 'Path of Exile',
      appId: 'steam',
      className: 'steam',
      instance: 'steam',
      source: 'kde-kwin-script',
    })

    expect(currentWaylandGameFocus()).toMatchObject({ game: false, reason: 'launcher-window' })
  })

  it('notifies recent-window listeners only when the hint list changes', () => {
    const listener = vi.fn()
    const off = onRecentWindowHintsChange(listener)

    publishRecentWindow({ title: 'Zed', appId: 'dev.zed.Zed' })
    expect(currentRecentWindowHints()).toEqual(['Zed|dev.zed.Zed'])
    expect(listener).toHaveBeenCalledOnce()

    publishRecentWindow({ title: 'Zed', appId: 'dev.zed.Zed' })
    expect(listener).toHaveBeenCalledOnce()

    off()
    publishRecentWindow({ title: 'Path of Exile 2', appId: 'pathofexilesteam.exe' })
    expect(listener).toHaveBeenCalledOnce()
  })
})
