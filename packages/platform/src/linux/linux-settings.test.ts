import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./common/global-shortcuts/evdev', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./common/global-shortcuts/evdev')>()),
  evdevKeyboardsReadable: () => true,
}))
import {
  capturePlatformStartupValues,
  platformBanners,
  type PlatformSettingDescriptor,
} from '../common/platform-settings'
import type { PlatformEnv } from '../types'
import { MANAGED_OZONE_ENV } from './common/display'
import { __resetLinuxGameDisplayModeForTests, reportLinuxGameDisplayMode } from './common/game-display-mode'
import { __resetLinuxLayerShellCapabilityForTests, setLinuxLayerShellCapability } from './common/layer-shell/windowing'
import {
  registerNativeOverlayBackend,
  unregisterNativeOverlayBackend,
  type NativeOverlayServices,
} from './common/native-overlay'
import {
  linuxSettingsView,
  LINUX_SETTING_IDS,
  resolveLinuxClipboardBackend,
  toLinuxDesktopFromEnvironment,
  toLinuxDesktopPreference,
  toLinuxGameDisplayModePreference,
} from './linux-settings'
import { resolveLinuxEffectiveBackendsSnapshot } from './effective-backends'

const env = (vars: Record<string, string> = {}, argv: string[] = ['scalpel']): PlatformEnv => ({
  platform: 'linux',
  env: vars,
  argv,
})

function setting(id: string) {
  const view = linuxSettingsView({ env: env() })
  for (const section of view.sections) {
    const found = section.settings.find((candidate) => candidate.id === id)
    if (found) return found
  }
  throw new Error(`missing setting ${id}`)
}

function noticeKeys(descriptor: PlatformSettingDescriptor): string[] {
  return (descriptor.notices ?? []).map((notice) => notice.messageKey)
}

afterEach(() => {
  __resetLinuxGameDisplayModeForTests()
  __resetLinuxLayerShellCapabilityForTests()
})

describe('linuxSettingsView', () => {
  it('reports unavailable outside Linux', () => {
    expect(linuxSettingsView({ env: { ...env(), platform: 'win32' } })).toEqual({
      available: false,
      sections: [],
    })
  })

  it('keeps the two primary selectors first and moves the desktop selector into advanced', () => {
    const view = linuxSettingsView({ env: env() })
    expect(view.available).toBe(true)
    expect(view.sections.map((section) => section.id)).toEqual(['display', 'advanced'])
    expect(view.sections[0].settings.map((item) => item.id)).toEqual([
      LINUX_SETTING_IDS.displayMode,
      LINUX_SETTING_IDS.gameDisplayMode,
    ])

    const advanced = view.sections[1]
    expect(advanced.collapsed).toBe(true)
    expect(advanced.settings.map((item) => item.id)).toEqual([
      LINUX_SETTING_IDS.desktopEnvironment,
      LINUX_SETTING_IDS.windowingMode,
      LINUX_SETTING_IDS.inputBackend,
      LINUX_SETTING_IDS.clipboardBackend,
      LINUX_SETTING_IDS.shortcutBackend,
    ])
    const desktop = advanced.settings[0]
    expect(desktop.value).toBe('auto')
    expect(desktop.requiresRestart).not.toBe(true)

    const windowing = advanced.settings[1]
    expect(windowing.availability).toBe('available')
    expect(windowing.requiresRestart).toBe(true)
    // No detected desktop has a layer-shell path, so the option is not offered.
    expect(windowing.options.map((option) => option.id)).toEqual(['auto', 'x11', 'window'])

    // Running X11 only offers the backends it can actually use.
    const input = advanced.settings[2]
    expect(input.availability).toBe('available')
    expect(input.requiresRestart).not.toBe(true)
    expect(input.options.map((option) => option.id)).toEqual(['auto', 'uiohook'])

    const clipboard = advanced.settings[3]
    expect(clipboard.availability).toBe('available')
    expect(clipboard.requiresRestart).not.toBe(true)
    expect(clipboard.options.map((option) => option.id)).toEqual(['auto', 'native'])

    const shortcut = advanced.settings[4]
    expect(shortcut.availability).toBe('available')
    expect(shortcut.requiresRestart).toBe(true)
    expect(shortcut.options.map((option) => option.id)).toEqual(['auto', 'evdev', 'electron'])
  })

  it('offers only the backends the running display server can use', () => {
    const wayland = linuxSettingsView({
      env: env({ XDG_CURRENT_DESKTOP: 'KDE', WAYLAND_DISPLAY: 'wayland-1', DISPLAY: ':0' }, [
        'scalpel',
        '--ozone-platform=wayland',
      ]),
      displayMode: 'wayland',
      layerShellCapability: { available: true },
    }).sections[1].settings

    expect(wayland[1].options.map((option) => option.id)).toEqual(['auto', 'x11', 'window', 'layer-shell'])
    // KWin types through ydotoold and has no virtual keyboard, so Compositor
    // keyboard is not offered here.
    expect(wayland[2].options.map((option) => option.id)).toEqual(['auto', 'ydotool', 'wtype'])
    expect(wayland[3].options.map((option) => option.id)).toEqual(['auto', 'wl-clipboard', 'compositor', 'native'])
    expect(wayland[4].options.map((option) => option.id)).toEqual(['auto', 'evdev', 'portal'])

    // Without an X server there is nothing for the X11 windowing mode to use.
    const noXwayland = linuxSettingsView({
      env: env({ WAYLAND_DISPLAY: 'wayland-1' }, ['scalpel', '--ozone-platform=wayland']),
      displayMode: 'wayland',
      layerShellCapability: { available: true },
    }).sections[1].settings[1]
    expect(noXwayland.options.map((option) => option.id)).toEqual(['auto', 'window', 'layer-shell'])
  })

  it('offers the compositor keyboard only when the overlay host can type', () => {
    const view = () =>
      linuxSettingsView({
        env: env({ XDG_CURRENT_DESKTOP: 'KDE', WAYLAND_DISPLAY: 'wayland-1' }, ['scalpel', '--ozone-platform=wayland']),
        displayMode: 'wayland',
        layerShellCapability: { available: true },
      }).sections[1].settings[2]

    registerNativeOverlayBackend({
      id: 'layer-shell',
      features: { nativeKeys: true },
    } as unknown as NativeOverlayServices)
    try {
      expect(view().options.map((option) => option.id)).toContain('compositor')
    } finally {
      unregisterNativeOverlayBackend()
    }

    expect(view().options.map((option) => option.id)).not.toContain('compositor')
  })

  it('banners a pending display-mode change even though the running mode is unchanged', () => {
    const startup = capturePlatformStartupValues(linuxSettingsView({ env: env(), displayMode: 'x11' }))
    const changed = linuxSettingsView({ env: env(), displayMode: 'wayland' })
    expect(changed.sections[0].settings[0].appliedValue).toBe('x11')
    expect(platformBanners(changed, startup)).toEqual([
      {
        id: 'restart',
        messageKey: 'settings_linux_restart_notice',
        tone: 'warn',
        action: { kind: 'restart', labelKey: 'common_restart' },
      },
    ])
    // Reverting the selection clears the banner immediately.
    expect(platformBanners(linuxSettingsView({ env: env(), displayMode: 'x11' }), startup)).toEqual([])
  })

  it('locks the backend selectors until a pending display-mode restart is applied', () => {
    const pending = linuxSettingsView({
      env: env({ WAYLAND_DISPLAY: 'wayland-1' }),
      displayMode: 'wayland',
    })
    const advanced = pending.sections[1].settings
    expect(advanced[1].availability).toBe('available')
    for (const setting of advanced.slice(2)) {
      expect(setting.availability).toBe('disabled')
      expect(setting.disabledLabelKey).toBe('settings_linux_restart_required')
    }

    // Reverting the display selection unlocks everything immediately.
    const reverted = linuxSettingsView({
      env: env({ WAYLAND_DISPLAY: 'wayland-1' }),
      displayMode: 'x11',
    }).sections[1].settings
    for (const setting of reverted.slice(2)) {
      expect(setting.availability).toBe('available')
      expect(setting.disabledLabelKey).toBeUndefined()
    }
    expect(noticeKeys(reverted[1])).toEqual([])
  })

  it('does not lock the backends when the pending display mode is unreachable', () => {
    const view = linuxSettingsView({ env: env(), displayMode: 'wayland' })
    expect(noticeKeys(view.sections[0].settings[0])).toContain('settings_linux_display_wayland_unavailable')
    for (const setting of view.sections[1].settings.slice(2)) {
      expect(setting.availability).toBe('available')
    }
  })

  it('disables the display selector when an explicit Ozone flag is present', () => {
    const display = linuxSettingsView({
      env: env({}, ['scalpel', '--ozone-platform=wayland']),
    }).sections[0].settings[0]

    expect(display.value).toBe('wayland')
    expect(display.availability).toBe('disabled')
    expect(display.hintKey).toBe('settings_linux_mode_flag_hint')
    expect(display.hintParams).toEqual({ mode: 'wayland' })
    expect(display.requiresRestart).toBe(true)
  })

  it('makes Auto follow the selected display mode immediately', () => {
    expect(toLinuxGameDisplayModePreference('detect')).toBe('detect')

    const auto = linuxSettingsView({ env: env(), displayMode: 'x11' }).sections[0].settings[1]
    expect(auto.value).toBe('auto')
    expect(auto.effectiveValue).toBe('x11')
    expect(auto.options[0].labelKey).toBe('settings_linux_game_mode_auto_scalpel')
    expect(auto.options[0].effectiveLabelKey).toBeUndefined()
    expect(auto.hintKey).toBe('settings_linux_game_mode_auto_hint')
    expect(noticeKeys(auto)).toEqual([])

    // A saved change is shown before the restart that applies it, so Auto must
    // already read Wayland instead of waiting for the running Ozone mode.
    const pending = linuxSettingsView({
      env: env({ [MANAGED_OZONE_ENV]: '1' }, ['scalpel', '--ozone-platform=x11']),
      displayMode: 'wayland',
      detectedGameMode: 'x11',
    }).sections[0].settings[1]
    expect(pending.effectiveValue).toBe('wayland')
    expect(pending.options[0].effectiveLabelKey).toBeUndefined()
    expect(noticeKeys(pending)).toEqual([])

    const detecting = linuxSettingsView({
      env: env({ HYPRLAND_INSTANCE_SIGNATURE: 'abc' }),
      displayMode: 'x11',
      gameDisplayMode: 'detect',
    }).sections[0].settings[1]
    expect(detecting.effectiveValue).toBeUndefined()
    expect(detecting.hintParams).toBeUndefined()
    expect(detecting.options[1].effectiveLabelKey).toBe('settings_linux_game_mode_waiting')
    expect(noticeKeys(detecting)).toEqual([])

    const detected = linuxSettingsView({
      env: env({ HYPRLAND_INSTANCE_SIGNATURE: 'abc' }),
      displayMode: 'x11',
      detectedGameMode: 'wayland',
      gameDisplayMode: 'detect',
    }).sections[0].settings[1]
    expect(detected.effectiveValue).toBe('wayland')
    expect(detected.hintParams).toBeUndefined()
    expect(detected.options[1].effectiveLabelKey).toBe('settings_linux_game_mode_wayland')
    expect(noticeKeys(detected)).toEqual(['settings_linux_game_mode_mismatch'])

    const overridden = linuxSettingsView({
      env: env(),
      displayMode: 'x11',
      detectedGameMode: 'wayland',
      gameDisplayMode: 'x11',
    }).sections[0].settings[1]
    expect(overridden.effectiveValue).toBe('x11')
    expect(noticeKeys(overridden)).toEqual([])

    // An explicit launch flag is authoritative for the selector and Auto.
    const explicitWayland = linuxSettingsView({
      env: env({ HYPRLAND_INSTANCE_SIGNATURE: 'abc' }, ['scalpel', '--ozone-platform=wayland']),
      displayMode: 'x11',
      detectedGameMode: 'wayland',
    }).sections[0].settings[1]
    expect(explicitWayland.effectiveValue).toBe('wayland')
    expect(noticeKeys(explicitWayland)).toEqual([])

    const explicitX11 = linuxSettingsView({
      env: env({}, ['scalpel', '--ozone-platform=x11']),
      displayMode: 'wayland',
    }).sections[0].settings[1]
    expect(explicitX11.effectiveValue).toBe('x11')
    expect(explicitX11.options[0].labelKey).toBe('settings_linux_game_mode_auto_scalpel')
    expect(explicitX11.options[0].effectiveLabelKey).toBeUndefined()
    expect(noticeKeys(explicitX11)).toEqual([])
  })

  it('offers Detect only where a pre-attach game-mode probe exists', () => {
    const generic = linuxSettingsView({
      env: env({ WAYLAND_DISPLAY: 'wayland-1' }),
      displayMode: 'wayland',
    }).sections[0].settings[1]
    expect(generic.options.map((option) => option.id)).toEqual(['auto', 'x11', 'wayland'])
    expect(noticeKeys(generic)).toEqual(['settings_linux_game_mode_detection_unavailable'])

    const storedDetect = linuxSettingsView({
      env: env({ WAYLAND_DISPLAY: 'wayland-1' }),
      displayMode: 'wayland',
      gameDisplayMode: 'detect',
    }).sections[0].settings[1]
    expect(storedDetect.value).toBe('auto')

    const hyprland = linuxSettingsView({
      env: env({ HYPRLAND_INSTANCE_SIGNATURE: 'abc' }),
      displayMode: 'wayland',
    }).sections[0].settings[1]
    expect(hyprland.options.map((option) => option.id)).toEqual(['auto', 'detect', 'x11', 'wayland'])
    expect(noticeKeys(hyprland)).toEqual([])

    // X11-only sessions have no Wayland game to detect, so no notice either.
    const x11Only = linuxSettingsView({
      env: env({ DISPLAY: ':0', XDG_CURRENT_DESKTOP: 'XFCE' }),
      displayMode: 'x11',
    }).sections[0].settings[1]
    expect(x11Only.options.map((option) => option.id)).toEqual(['auto', 'x11', 'wayland'])
    expect(noticeKeys(x11Only)).toEqual([])
  })

  it('offers live-only game detection on Sway and Umbriel while running Wayland', () => {
    const sway = linuxSettingsView({
      env: env({ SWAYSOCK: '/run/sway.sock', WAYLAND_DISPLAY: 'wayland-1' }, ['scalpel', '--ozone-platform=wayland']),
      displayMode: 'wayland',
      gameDisplayMode: 'detect',
    }).sections[0].settings[1]
    expect(sway.options.map((option) => option.id)).toEqual(['auto', 'detect', 'x11', 'wayland'])
    expect(noticeKeys(sway)).toEqual(['settings_linux_game_mode_live_detection'])

    // With Scalpel on X11 the layer-shell tracker is not running, so there is
    // nothing live to read.
    const swayOnX11 = linuxSettingsView({
      env: env({ SWAYSOCK: '/run/sway.sock', WAYLAND_DISPLAY: 'wayland-1', DISPLAY: ':0' }),
      displayMode: 'x11',
      gameDisplayMode: 'detect',
    }).sections[0].settings[1]
    expect(swayOnX11.value).toBe('auto')
    expect(swayOnX11.options.map((option) => option.id)).toEqual(['auto', 'x11', 'wayland'])
    expect(noticeKeys(swayOnX11)).toEqual(['settings_linux_game_mode_detection_unavailable'])
  })

  it('uses a managed Ozone flag without locking the selector', () => {
    const settings = linuxSettingsView({
      env: env({ HYPRLAND_INSTANCE_SIGNATURE: 'abc', [MANAGED_OZONE_ENV]: '1' }, [
        'scalpel',
        '--ozone-platform=wayland',
      ]),
      displayMode: 'wayland',
      detectedGameMode: 'wayland',
    }).sections[0].settings

    expect(settings[0].value).toBe('wayland')
    expect(settings[0].availability).toBe('available')
    expect(noticeKeys(settings[1])).toEqual([])
  })

  it('shows the game-mode warning without a display switch action while the mode is pending', () => {
    const view = linuxSettingsView({
      env: env({ HYPRLAND_INSTANCE_SIGNATURE: 'abc', [MANAGED_OZONE_ENV]: '1' }, ['scalpel', '--ozone-platform=x11']),
      displayMode: 'wayland',
      detectedGameMode: 'wayland',
      gameDisplayMode: 'detect',
    })

    const display = view.sections[0].settings[0]
    expect(display.value).toBe('wayland')
    expect(display.appliedValue).toBe('x11')
    expect(display.availability).toBe('available')
    expect(display.hintKey).toBe('settings_linux_mode_pending_hint')
    expect(display.hintParams).toEqual({ mode: 'x11' })

    const game = view.sections[0].settings[1]
    expect(game.value).toBe('detect')
    expect(game.notices).toEqual([
      {
        messageKey: 'settings_linux_game_mode_mismatch',
        params: undefined,
        tone: 'warn',
      },
    ])
    expect(platformBanners(view, {})).toEqual([])
    expect(view.optionValueLabelKey).toBe('settings_linux_option_value')
    expect(view.restartNoticeKey).toBe('settings_linux_restart_notice')
  })

  it('does not offer the display switch action when a launch flag controls the mode', () => {
    const game = linuxSettingsView({
      env: env({ HYPRLAND_INSTANCE_SIGNATURE: 'abc' }, ['scalpel', '--ozone-platform=x11']),
      detectedGameMode: 'wayland',
      gameDisplayMode: 'detect',
    }).sections[0].settings[1]

    expect(noticeKeys(game)).toEqual(['settings_linux_game_mode_mismatch'])
    expect(game.notices?.[0]?.action).toBeUndefined()
  })

  it('shows the detected desktop read-only until manual overrides are verified', () => {
    expect(toLinuxDesktopPreference('gnome')).toBe('auto')
    // Manual overrides are disabled, but detection still maps to an adapter.
    expect(toLinuxDesktopPreference('sway')).toBe('auto')
    expect(toLinuxDesktopFromEnvironment('sway')).toBe('sway')

    const auto = setting(LINUX_SETTING_IDS.desktopEnvironment)
    expect(auto.value).toBe('auto')
    expect(auto.availability).toBe('disabled')
    expect(auto.options[0].effectiveLabelKey).toBe('settings_linux_desktop_unknown')
    expect(auto.requiresRestart).toBeUndefined()
    expect(auto.options.map((option) => option.id)).toEqual(['auto'])
    expect(auto.options[0].labelKey).toBe('settings_linux_desktop_auto')

    const hyprland = linuxSettingsView({
      env: env({ HYPRLAND_INSTANCE_SIGNATURE: 'abc' }),
    }).sections[1].settings[0]
    expect(hyprland.value).toBe('auto')
    expect(hyprland.availability).toBe('disabled')
    expect(hyprland.effectiveValue).toBe('hyprland')
    expect(hyprland.options[0].effectiveLabelKey).toBe('settings_linux_backend_hyprland')
    expect(noticeKeys(hyprland)).toEqual([])

    const niri = linuxSettingsView({ env: env({ NIRI_SOCKET: '/run/niri.sock' }) }).sections[1].settings[0]
    expect(niri.effectiveValue).toBe('niri')
    expect(niri.options[0].effectiveLabelKey).toBe('settings_linux_desktop_niri')

    const sway = linuxSettingsView({ env: env({ SWAYSOCK: '/run/sway.sock' }) }).sections[1].settings[0]
    expect(sway.effectiveValue).toBe('sway')
    expect(sway.options[0].effectiveLabelKey).toBe('settings_linux_desktop_sway')

    // A stored override is ignored while manual selection is disabled, so the
    // view can never disagree with the detected profile.
    const stored = linuxSettingsView({
      env: env({ HYPRLAND_INSTANCE_SIGNATURE: 'abc' }),
      desktopEnvironment: 'kde-plasma',
    }).sections[1].settings[0]
    expect(stored.value).toBe('auto')
    expect(stored.effectiveValue).toBe('hyprland')
    expect(noticeKeys(stored)).toEqual([])
  })

  it('hides layer-shell on desktops without a path and explains the fallback', () => {
    const gnome = linuxSettingsView({
      env: env({ XDG_CURRENT_DESKTOP: 'GNOME', WAYLAND_DISPLAY: 'wayland-1', DISPLAY: ':0' }, [
        'scalpel',
        '--ozone-platform=wayland',
      ]),
      displayMode: 'wayland',
    })
    const [desktop, windowing] = gnome.sections[1].settings
    expect(desktop.options[0].effectiveLabelKey).toBe('settings_linux_desktop_gnome')
    expect(noticeKeys(desktop)).toContain('settings_linux_desktop_no_layer_shell')
    expect(windowing.options.map((option) => option.id)).toEqual(['auto', 'x11', 'window'])
    // Without a layer-shell host, Auto is a regular window on Wayland.
    expect(windowing.appliedValue).toBe('window')

    const hyprland = linuxSettingsView({
      env: env({ HYPRLAND_INSTANCE_SIGNATURE: 'abc', DISPLAY: ':0' }, ['scalpel', '--ozone-platform=wayland']),
      displayMode: 'wayland',
      layerShellCapability: { available: true },
    })
    expect(hyprland.sections[1].settings[1].options.map((option) => option.id)).toEqual([
      'auto',
      'x11',
      'window',
      'layer-shell',
    ])
    expect(noticeKeys(hyprland.sections[1].settings[0])).toEqual([])
  })

  it('detects COSMIC and uses the generic layer-shell path', () => {
    const view = linuxSettingsView({
      env: env({ XDG_CURRENT_DESKTOP: 'COSMIC', WAYLAND_DISPLAY: 'wayland-1', DISPLAY: ':0' }, [
        'scalpel',
        '--ozone-platform=wayland',
      ]),
      displayMode: 'wayland',
      layerShellCapability: { available: true },
    })
    const [desktop, windowing] = view.sections[1].settings
    expect(desktop.options[0].effectiveLabelKey).toBe('settings_linux_desktop_cosmic')
    // COSMIC has no geometry IPC of its own.
    expect(noticeKeys(desktop)).toEqual(['settings_linux_desktop_geometry_approximate'])
    expect(windowing.options.map((option) => option.id)).toEqual(['auto', 'x11', 'window', 'layer-shell'])
    expect(windowing.appliedValue).toBe('layer-shell')
  })

  it('warns when a layer-shell desktop cannot report exact geometry', () => {
    const wayland = env({ WAYLAND_DISPLAY: 'wayland-1' }, ['scalpel', '--ozone-platform=wayland'])
    const base = {
      env: wayland,
      displayMode: 'wayland',
      layerShellCapability: { available: true },
    } as const

    const generic = linuxSettingsView(base).sections[1].settings[0]
    expect(generic.options[0].effectiveLabelKey).toBe('settings_linux_mode_wayland')
    expect(noticeKeys(generic)).toContain('settings_linux_desktop_geometry_approximate')

    const hyprland = linuxSettingsView({
      ...base,
      env: env({ HYPRLAND_INSTANCE_SIGNATURE: 'abc' }, ['scalpel', '--ozone-platform=wayland']),
    }).sections[1].settings[0]
    expect(noticeKeys(hyprland)).toEqual([])

    // A regular window does not need exact game bounds.
    const windowed = linuxSettingsView({ ...base, windowingMode: 'window' }).sections[1].settings[0]
    expect(noticeKeys(windowed)).toEqual([])
  })

  it('shows detected Umbriel and generic sessions instead of an unknown state', () => {
    const umbriel = linuxSettingsView({ env: env({ XDG_CURRENT_DESKTOP: 'umbriel' }) }).sections[1].settings[0]
    expect(umbriel).toMatchObject({
      effectiveValue: 'umbriel',
      errorKey: 'settings_linux_backend_error',
    })
    expect(umbriel.options[0].effectiveLabelKey).toBe('settings_linux_desktop_umbriel')
    expect(noticeKeys(umbriel)).toEqual([])

    const wayland = linuxSettingsView({ env: env({ WAYLAND_DISPLAY: 'wayland-1' }) }).sections[1].settings[0]
    expect(wayland.options[0].effectiveLabelKey).toBe('settings_linux_mode_wayland')

    const x11 = linuxSettingsView({ env: env({ DISPLAY: ':0' }) }).sections[1].settings[0]
    expect(x11.options[0].effectiveLabelKey).toBe('settings_linux_mode_x11')
  })

  it('uses the live tracker game mode when no compositor probe result is supplied', () => {
    reportLinuxGameDisplayMode('wayland', 'umbriel')
    const game = linuxSettingsView({
      env: env({ HYPRLAND_INSTANCE_SIGNATURE: 'abc' }),
      displayMode: 'x11',
      gameDisplayMode: 'detect',
    }).sections[0].settings[1]

    expect(game.effectiveValue).toBe('wayland')
    expect(game.options[1].effectiveLabelKey).toBe('settings_linux_game_mode_wayland')
    expect(game.hintParams).toBeUndefined()
  })

  it('waits instead of trusting X11 geometry as a game mode on native Wayland', () => {
    reportLinuxGameDisplayMode('x11', 'x11-geometry')
    const game = linuxSettingsView({
      env: env({ HYPRLAND_INSTANCE_SIGNATURE: 'abc' }, ['scalpel', '--ozone-platform=wayland']),
      nativeWayland: true,
      displayMode: 'wayland',
      gameDisplayMode: 'detect',
    }).sections[0].settings[1]

    expect(game.effectiveValue).toBeUndefined()
    expect(game.options[1].effectiveLabelKey).toBe('settings_linux_game_mode_waiting')
  })

  it('resolves clipboard Auto to the compositor when a host provides one', () => {
    expect(resolveLinuxClipboardBackend('auto', true, true)).toBe('compositor')
    expect(resolveLinuxClipboardBackend('auto', true, false)).toBe('wl-clipboard')
    expect(resolveLinuxClipboardBackend('auto', false, true)).toBe('native')
  })

  it('resolves Auto windowing from the desktop default and layer-shell capability', () => {
    const auto = linuxSettingsView({ env: env(), displayMode: 'x11' }).sections[1].settings[1]
    expect(auto.value).toBe('auto')
    expect(auto.appliedValue).toBe('x11')
    expect(auto.effectiveValue).toBe('x11')
    expect(auto.options[0].effectiveLabelKey).toBe('settings_linux_backend_portal')
    expect(noticeKeys(auto)).toEqual([])
    expect(auto.errorKey).toBe('settings_linux_backend_error')

    // An applied Wayland mode is enough for Auto to advertise layer shell.
    const ready = linuxSettingsView({
      env: env({ WAYLAND_DISPLAY: 'wayland-1' }, ['scalpel', '--ozone-platform=wayland']),
      displayMode: 'wayland',
      layerShellCapability: { available: true },
    }).sections[1].settings[1]
    expect(ready.effectiveValue).toBe('layer-shell')
    expect(ready.options[0].effectiveLabelKey).toBe('settings_linux_backend_layer_shell')
    expect(noticeKeys(ready)).toEqual([])

    // A saved Wayland preference does not change the active X11 mode: Auto
    // stays on X11 until the process restarts in Wayland.
    const pendingOnX11 = linuxSettingsView({
      env: env(),
      desktopEnvironment: 'hyprland',
      displayMode: 'wayland',
      layerShellCapability: { available: true },
    }).sections[1].settings[1]
    expect(pendingOnX11.appliedValue).toBe('x11')
    expect(pendingOnX11.effectiveValue).toBe('x11')
    expect(pendingOnX11.options[0].effectiveLabelKey).toBe('settings_linux_backend_portal')
    expect(noticeKeys(pendingOnX11)).toEqual([])

    // Once the process actually runs Wayland, the desktop default applies.
    const defaulted = linuxSettingsView({
      env: env({ WAYLAND_DISPLAY: 'wayland-1' }, ['scalpel', '--ozone-platform=wayland']),
      desktopEnvironment: 'hyprland',
      displayMode: 'wayland',
      layerShellCapability: { available: true },
    }).sections[1].settings[1]
    expect(defaulted.appliedValue).toBe('layer-shell')
    expect(defaulted.options[0].effectiveLabelKey).toBe('settings_linux_backend_layer_shell')

    const explicitX11 = linuxSettingsView({
      env: env({ DISPLAY: ':0' }, ['scalpel', '--ozone-platform=wayland']),
      windowingMode: 'x11',
      layerShellCapability: { available: true },
    }).sections[1].settings[1]
    expect(explicitX11.effectiveValue).toBe('x11')
    expect(noticeKeys(explicitX11)).toEqual([])

    const explicitWithDefault = linuxSettingsView({
      env: env(),
      desktopEnvironment: 'hyprland',
      displayMode: 'wayland',
      windowingMode: 'x11',
      layerShellCapability: { available: true },
    }).sections[1].settings[1]
    expect(explicitWithDefault.effectiveValue).toBe('x11')

    const stalePreference = linuxSettingsView({
      env: env(),
      windowingMode: 'kwin-layer-shell',
    }).sections[1].settings[1]
    expect(stalePreference.value).toBe('auto')
  })

  it('uses the active display server for windowing Auto and compatibility', () => {
    const pending = linuxSettingsView({
      env: env(),
      displayMode: 'wayland',
      windowingMode: 'auto',
      layerShellCapability: { available: true },
    })
    const display = pending.sections[0].settings[0]
    expect(display.appliedValue).toBe('x11')
    expect(display.hintKey).toBe('settings_linux_mode_pending_hint')

    const auto = pending.sections[1].settings[1]
    expect(auto.value).toBe('auto')
    expect(auto.appliedValue).toBe('x11')
    expect(auto.effectiveValue).toBe('x11')
    expect(noticeKeys(auto)).toEqual([])

    // A stored layer-shell choice on X11 reads Auto; the option is not offered.
    const stored = linuxSettingsView({
      env: env({ XDG_CURRENT_DESKTOP: 'KDE' }),
      displayMode: 'wayland',
      windowingMode: 'layer-shell',
      layerShellCapability: { available: true },
    }).sections[1].settings[1]
    expect(stored.value).toBe('auto')
    expect(stored.appliedValue).toBe('x11')
    expect(stored.options.map((option) => option.id)).toEqual(['auto', 'x11', 'window'])
    expect(noticeKeys(stored)).toEqual([])

    // Once the process actually runs Wayland, layer-shell is selectable.
    const wayland = linuxSettingsView({
      env: env({ XDG_CURRENT_DESKTOP: 'KDE', WAYLAND_DISPLAY: 'wayland-1' }, ['scalpel', '--ozone-platform=wayland']),
      displayMode: 'wayland',
      windowingMode: 'layer-shell',
      layerShellCapability: { available: true },
    }).sections[1].settings[1]
    expect(wayland.value).toBe('layer-shell')
    expect(wayland.appliedValue).toBe('layer-shell')
    expect(noticeKeys(wayland)).toEqual([])
  })

  it('falls back to a regular window with a translated reason when the layer-shell host is unavailable', () => {
    const windowing = linuxSettingsView({
      env: env({ XDG_CURRENT_DESKTOP: 'KDE' }, ['scalpel', '--ozone-platform=wayland']),
      displayMode: 'wayland',
      windowingMode: 'layer-shell',
      layerShellCapability: { available: false, reasonKey: 'settings_linux_unavailable_hint' },
    }).sections[1].settings[1]

    expect(windowing.effectiveValue).toBe('window')
    expect(noticeKeys(windowing)).toEqual(['settings_linux_backend_fallback'])
    expect(windowing.notices?.[0]?.params).toEqual({ reasonLabelKey: 'settings_linux_unavailable_hint' })
    expect(windowing.notices?.[0]?.action).toEqual({
      kind: 'set-setting',
      labelKey: 'settings_linux_backend_window',
      settingId: LINUX_SETTING_IDS.windowingMode,
      value: 'window',
    })
  })

  it('drops stored backend choices the running display server cannot use', () => {
    const advanced = linuxSettingsView({
      env: env(),
      displayMode: 'x11',
      clipboardBackend: 'wl-clipboard',
      inputBackend: 'ydotool',
      shortcutBackend: 'portal',
    }).sections[1].settings

    const byId = (id: string) => advanced.find((item) => item.id === id)
    const clipboard = byId(LINUX_SETTING_IDS.clipboardBackend)!
    expect(clipboard.value).toBe('auto')
    expect(clipboard.appliedValue).toBe('native')
    expect(clipboard.options.map((option) => option.id)).toEqual(['auto', 'native'])

    const input = byId(LINUX_SETTING_IDS.inputBackend)!
    expect(input.value).toBe('auto')
    expect(input.appliedValue).toBe('uiohook')
    expect(input.options.map((option) => option.id)).toEqual(['auto', 'uiohook'])

    const shortcut = byId(LINUX_SETTING_IDS.shortcutBackend)!
    expect(shortcut.value).toBe('auto')
    expect(shortcut.appliedValue).toBe('electron')
    expect(shortcut.options.map((option) => option.id)).toEqual(['auto', 'evdev', 'electron'])
  })

  it('judges Auto by its resolved backend and stays quiet when the guess is workable', () => {
    // On X11 every Auto guess resolves to an X11-capable backend: no warnings.
    const x11 = linuxSettingsView({ env: env(), displayMode: 'x11' })
    for (const item of x11.sections[1].settings) expect(item.notices ?? []).toEqual([])
    const x11Shortcut = x11.sections[1].settings[4]
    expect(x11Shortcut.effectiveValue).toBe('electron')

    // On native Wayland without a layer-shell host, Auto shortcuts resolve to
    // the portal, which is compatible with Wayland: no warning either.
    const wayland = linuxSettingsView({
      env: env({}, ['scalpel', '--ozone-platform=wayland']),
      displayMode: 'wayland',
    })
    const shortcut = wayland.sections[1].settings[4]
    expect(shortcut.value).toBe('auto')
    expect(shortcut.effectiveValue).toBe('portal')
    expect(noticeKeys(shortcut)).toEqual([])
  })

  it('suggests Wayland when X11 leaves this desktop layer shell unused, without an action', () => {
    const kdeEnv = env({ XDG_CURRENT_DESKTOP: 'KDE', WAYLAND_DISPLAY: 'wayland-1', DISPLAY: ':0' })
    const view = linuxSettingsView({
      env: kdeEnv,
      displayMode: 'x11',
      layerShellCapability: { available: true, backendId: 'kwin-layer-shell' },
    })
    const display = view.sections[0].settings[0]
    expect(noticeKeys(display)).toEqual(['settings_linux_display_layer_shell_suggested'])
    expect(display.notices?.[0]?.action).toBeUndefined()

    // Selecting Wayland hides the nudge while the restart is pending.
    const pending = linuxSettingsView({
      env: kdeEnv,
      nativeWayland: false,
      displayMode: 'wayland',
      layerShellCapability: { available: true, backendId: 'kwin-layer-shell' },
    })
    expect(noticeKeys(pending.sections[0].settings[0])).toEqual([])

    // Switching a running Wayland session back to X11 brings the nudge back
    // before the restart.
    const backToX11 = linuxSettingsView({
      env: kdeEnv,
      nativeWayland: true,
      displayMode: 'x11',
      layerShellCapability: { available: true, backendId: 'kwin-layer-shell' },
    })
    expect(noticeKeys(backToX11.sections[0].settings[0])).toEqual(['settings_linux_display_layer_shell_suggested'])

    // X11 does not offer layer-shell, but the display nudge still explains how
    // to reach the native overlay.
    const explicit = linuxSettingsView({
      env: kdeEnv,
      displayMode: 'x11',
      windowingMode: 'layer-shell',
      layerShellCapability: { available: true, backendId: 'kwin-layer-shell' },
    })
    expect(noticeKeys(explicit.sections[0].settings[0])).toEqual(['settings_linux_display_layer_shell_suggested'])
    expect(explicit.sections[1].settings[1].value).toBe('auto')
    expect(noticeKeys(explicit.sections[1].settings[1])).toEqual([])

    // A desktop whose Auto guess is X11 gets no layer-shell nudge.
    const x11Desktop = linuxSettingsView({
      env: env({ DISPLAY: ':0', XDG_CURRENT_DESKTOP: 'XFCE' }),
      displayMode: 'x11',
    })
    expect(noticeKeys(x11Desktop.sections[0].settings[0])).toEqual([])

    // GNOME is in the defaults map but has no wlr-layer-shell path.
    const gnome = linuxSettingsView({
      env: env({ DISPLAY: ':0', XDG_CURRENT_DESKTOP: 'GNOME' }),
      displayMode: 'x11',
    })
    expect(noticeKeys(gnome.sections[0].settings[0])).toEqual([])

    // Already running Wayland: nothing to switch to.
    const wayland = linuxSettingsView({
      env: env({ XDG_CURRENT_DESKTOP: 'KDE', WAYLAND_DISPLAY: 'wayland-1' }, ['scalpel', '--ozone-platform=wayland']),
      displayMode: 'wayland',
      layerShellCapability: { available: true, backendId: 'kwin-layer-shell' },
    })
    expect(noticeKeys(wayland.sections[0].settings[0])).toEqual([])
  })

  it('treats Auto layer-shell as already applied once boot has probed the backend', () => {
    // Main captures startup values after native support has probed and
    // registered the backend. Capturing before that stored the pre-probe
    // `window` fallback and produced a permanent restart banner on KDE.
    setLinuxLayerShellCapability({ available: true, backendId: 'kwin-layer-shell' })
    const view = linuxSettingsView({
      env: env({ XDG_CURRENT_DESKTOP: 'KDE', WAYLAND_DISPLAY: 'wayland-1' }, ['scalpel', '--ozone-platform=wayland']),
    })

    const windowing = view.sections[1].settings[1]
    expect(windowing.value).toBe('auto')
    expect(windowing.appliedValue).toBe('layer-shell')
    expect(platformBanners(view, capturePlatformStartupValues(view))).toEqual([])
  })

  it('reports the same applied backends as the diagnostic snapshot', () => {
    const options = {
      displayMode: 'wayland',
      desktopEnvironment: 'kde-plasma',
      windowingMode: 'window',
      shortcutBackend: 'portal',
      clipboardBackend: 'native',
      inputBackend: 'ydotool',
    } as const
    const native = env({ XDG_CURRENT_DESKTOP: 'KDE', WAYLAND_DISPLAY: 'wayland-1' }, [
      'scalpel',
      '--ozone-platform=wayland',
    ])
    const snapshot = resolveLinuxEffectiveBackendsSnapshot({ env: native, ...options })
    const settings = linuxSettingsView({ env: native, ...options }).sections[1].settings
    const applied = (id: string) => settings.find((item) => item.id === id)?.appliedValue

    expect(snapshot?.windowing.resolved).toBe(applied(LINUX_SETTING_IDS.windowingMode))
    expect(snapshot?.shortcuts.resolved).toBe(applied(LINUX_SETTING_IDS.shortcutBackend))
    expect(snapshot?.clipboard.resolved).toBe(applied(LINUX_SETTING_IDS.clipboardBackend))
    expect(snapshot?.input.resolved).toBe(applied(LINUX_SETTING_IDS.inputBackend))
  })
})
