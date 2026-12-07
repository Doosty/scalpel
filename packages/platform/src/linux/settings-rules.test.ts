import { describe, expect, it } from 'vitest'
import { LINUX_SETTINGS_RULES } from './settings-rules-map'
import {
  evaluateLinuxSettingsRules,
  linuxDesktopDefaults,
  type LinuxSettingsFacts,
  type LinuxSettingKey,
} from './settings-rules'

const SETTING_KEYS: readonly LinuxSettingKey[] = [
  'displayMode',
  'gameDisplayMode',
  'desktopEnvironment',
  'windowingMode',
  'inputBackend',
  'clipboardBackend',
  'shortcutBackend',
]

const facts = (overrides: Partial<LinuxSettingsFacts> = {}): LinuxSettingsFacts => ({
  displayMode: 'x11',
  displayModeSelected: 'x11',
  gameDisplayMode: 'auto',
  desktopEnvironment: 'auto',
  detectedDesktopEnvironment: 'unknown',
  windowingMode: 'auto',
  inputBackend: 'auto',
  clipboardBackend: 'auto',
  shortcutBackend: 'auto',
  nativeWayland: false,
  nativeOverlay: false,
  portalUnavailable: false,
  layerShellAvailable: false,
  desktopSupportsLayerShell: false,
  desktopGeometryApproximate: false,
  xwaylandAvailable: true,
  waylandSessionAvailable: true,
  evdevReadable: true,
  ydotoolAvailable: true,
  wtypeAvailable: true,
  compositorKeyboardAvailable: false,
  compositorClipboardAvailable: false,
  wlClipboardAvailable: true,
  displayLocked: false,
  gameModeMismatch: false,
  gameModeDetectionAvailable: true,
  gameModeDetectionLiveOnly: false,
  ...overrides,
})

describe('Linux settings rules', () => {
  it('provides defaults from the selected desktop, then the detected one', () => {
    expect(evaluateLinuxSettingsRules(facts({ desktopEnvironment: 'sway' })).defaultsBySetting).toEqual({
      windowingMode: 'layer-shell',
    })
    // No layer-shell path: no default, so Auto is X11 on X11 and a regular
    // window on Wayland.
    expect(evaluateLinuxSettingsRules(facts({ detectedDesktopEnvironment: 'xfce' })).defaultsBySetting).toEqual({})
    expect(evaluateLinuxSettingsRules(facts({ detectedDesktopEnvironment: 'niri' })).defaultsBySetting).toEqual({
      windowingMode: 'layer-shell',
      shortcutBackend: 'evdev',
    })
    expect(
      evaluateLinuxSettingsRules(facts({ desktopEnvironment: 'hyprland', detectedDesktopEnvironment: 'xfce' }))
        .defaultsBySetting,
    ).toEqual({ windowingMode: 'layer-shell' })
    expect(evaluateLinuxSettingsRules(facts({ detectedDesktopEnvironment: 'kde' })).defaultsBySetting).toEqual({
      windowingMode: 'layer-shell',
    })
    expect(evaluateLinuxSettingsRules(facts()).defaultsBySetting).toEqual({})
  })

  it('nudges an X11 user toward Wayland only when the desktop prefers layer shell', () => {
    const suggested = evaluateLinuxSettingsRules(facts({ displayMode: 'x11', desktopSupportsLayerShell: true }))
    expect(suggested.noticesBySetting.displayMode?.map((notice) => notice.messageKey)).toEqual([
      'settings_linux_display_layer_shell_suggested',
    ])

    // Selecting Wayland hides the nudge even while the restart is pending.
    const pending = evaluateLinuxSettingsRules(
      facts({ displayMode: 'x11', displayModeSelected: 'wayland', desktopSupportsLayerShell: true }),
    )
    expect(pending.noticesBySetting.displayMode).toBeUndefined()

    // Switching from a running Wayland session back to X11 surfaces it again
    // before the restart, even while layer-shell is still the resolved mode.
    const backToX11 = evaluateLinuxSettingsRules(
      facts({
        displayMode: 'wayland',
        displayModeSelected: 'x11',
        desktopSupportsLayerShell: true,
        windowingMode: 'layer-shell',
      }),
    )
    expect(backToX11.noticesBySetting.displayMode?.map((notice) => notice.messageKey)).toEqual([
      'settings_linux_display_layer_shell_suggested',
    ])

    expect(
      evaluateLinuxSettingsRules(facts({ displayMode: 'x11', desktopSupportsLayerShell: false })).noticesBySetting
        .displayMode,
    ).toBeUndefined()
  })

  it('matches every field as AND and every value within a field as OR', () => {
    const mismatch = facts({ gameModeMismatch: true, displayLocked: false })
    expect(
      evaluateLinuxSettingsRules(mismatch).noticesBySetting.gameDisplayMode?.map((notice) => notice.messageKey),
    ).toEqual(['settings_linux_game_mode_mismatch'])

    const locked = evaluateLinuxSettingsRules({ ...mismatch, displayLocked: true })
    expect(locked.noticesBySetting.gameDisplayMode?.[0]?.action).toBeUndefined()
    expect(evaluateLinuxSettingsRules({ ...mismatch, gameModeMismatch: false }).noticesBySetting).toEqual({})
  })

  it('uses `not` so the Wayland and unavailable notices never stack for the same state', () => {
    const result = evaluateLinuxSettingsRules(
      facts({ windowingMode: 'layer-shell', displayMode: 'x11', layerShellAvailable: false }),
    )
    expect(result.noticesBySetting.windowingMode?.map((notice) => notice.messageKey)).toEqual([
      'settings_linux_windowing_wayland_required',
    ])
  })

  it('warns when the selected backend cannot run on this host', () => {
    const cases: Array<
      [Partial<LinuxSettingsFacts>, 'inputBackend' | 'clipboardBackend' | 'shortcutBackend' | 'displayMode', string]
    > = [
      [
        { nativeWayland: true, displayMode: 'wayland', inputBackend: 'uiohook' },
        'inputBackend',
        'settings_linux_input_uiohook_wayland',
      ],
      [
        { nativeWayland: true, displayMode: 'wayland', inputBackend: 'ydotool', ydotoolAvailable: false },
        'inputBackend',
        'settings_linux_input_ydotool_unavailable',
      ],
      [
        { nativeWayland: true, displayMode: 'wayland', inputBackend: 'wtype', wtypeAvailable: false },
        'inputBackend',
        'settings_linux_input_wtype_unavailable',
      ],
      [
        { nativeWayland: true, displayMode: 'wayland', inputBackend: 'wtype', wtypeAvailable: true },
        'inputBackend',
        'settings_linux_input_wtype_warning',
      ],
      [
        {
          nativeWayland: true,
          displayMode: 'wayland',
          inputBackend: 'compositor',
          compositorKeyboardAvailable: false,
        },
        'inputBackend',
        'settings_linux_input_compositor_unavailable',
      ],
      [{ inputBackend: 'unavailable' }, 'inputBackend', 'settings_linux_input_no_backend'],
      [
        { nativeWayland: true, displayMode: 'wayland', clipboardBackend: 'wl-clipboard', wlClipboardAvailable: false },
        'clipboardBackend',
        'settings_linux_clipboard_wl_unavailable',
      ],
      [
        {
          nativeWayland: true,
          displayMode: 'wayland',
          clipboardBackend: 'compositor',
          compositorClipboardAvailable: false,
        },
        'clipboardBackend',
        'settings_linux_clipboard_compositor_unavailable',
      ],
      [
        { nativeWayland: true, displayMode: 'wayland', shortcutBackend: 'electron' },
        'shortcutBackend',
        'settings_linux_shortcuts_electron_wayland',
      ],
      [
        { shortcutBackend: 'evdev', evdevReadable: false },
        'shortcutBackend',
        'settings_linux_shortcuts_evdev_unreadable',
      ],
      [
        { displayModeSelected: 'x11', xwaylandAvailable: false },
        'displayMode',
        'settings_linux_display_xwayland_missing',
      ],
    ]

    for (const [overrides, settingId, messageKey] of cases) {
      const notices = evaluateLinuxSettingsRules(facts(overrides)).noticesBySetting[settingId]
      expect(notices?.map((notice) => notice.messageKey)).toContain(messageKey)
    }
  })

  it('stays quiet when the selected backend is usable', () => {
    const notices = evaluateLinuxSettingsRules(
      facts({
        nativeWayland: true,
        displayMode: 'wayland',
        displayModeSelected: 'wayland',
        nativeOverlay: true,
        desktopSupportsLayerShell: true,
        inputBackend: 'ydotool',
        clipboardBackend: 'compositor',
        shortcutBackend: 'evdev',
        ydotoolAvailable: true,
        compositorClipboardAvailable: true,
        evdevReadable: true,
      }),
    )
    expect(notices.noticesBySetting).toEqual({})
  })

  it('warns when layer-shell has no exact geometry provider', () => {
    const approximate = evaluateLinuxSettingsRules(facts({ desktopGeometryApproximate: true }))
    expect(approximate.noticesBySetting.desktopEnvironment?.map((notice) => notice.messageKey)).toEqual([
      'settings_linux_desktop_geometry_approximate',
    ])
  })

  it('explains a Wayland desktop without a layer-shell path', () => {
    const unsupported = evaluateLinuxSettingsRules(facts({ nativeWayland: true, desktopSupportsLayerShell: false }))
    expect(unsupported.noticesBySetting.desktopEnvironment?.map((notice) => notice.messageKey)).toEqual([
      'settings_linux_desktop_no_layer_shell',
    ])

    const supported = evaluateLinuxSettingsRules(facts({ nativeWayland: true, desktopSupportsLayerShell: true }))
    expect(supported.noticesBySetting.desktopEnvironment).toBeUndefined()
  })

  it('explains when game-mode detection is unavailable on a Wayland session', () => {
    const unavailable = evaluateLinuxSettingsRules(
      facts({ gameModeDetectionAvailable: false, waylandSessionAvailable: true }),
    )
    expect(unavailable.noticesBySetting.gameDisplayMode?.map((notice) => notice.messageKey)).toEqual([
      'settings_linux_game_mode_detection_unavailable',
    ])

    const x11Only = evaluateLinuxSettingsRules(
      facts({ gameModeDetectionAvailable: false, waylandSessionAvailable: false }),
    )
    expect(x11Only.noticesBySetting.gameDisplayMode).toBeUndefined()
  })

  it('explains live-only game detection once Detect is chosen', () => {
    const detect = evaluateLinuxSettingsRules(facts({ gameModeDetectionLiveOnly: true, gameDisplayMode: 'detect' }))
    expect(detect.noticesBySetting.gameDisplayMode?.map((notice) => notice.messageKey)).toEqual([
      'settings_linux_game_mode_live_detection',
    ])

    const auto = evaluateLinuxSettingsRules(facts({ gameModeDetectionLiveOnly: true, gameDisplayMode: 'auto' }))
    expect(auto.noticesBySetting.gameDisplayMode).toBeUndefined()
  })

  it('warns when Wayland is selected without a Wayland session', () => {
    const unavailable = evaluateLinuxSettingsRules(
      facts({ displayModeSelected: 'wayland', waylandSessionAvailable: false }),
    )
    expect(unavailable.noticesBySetting.displayMode?.map((notice) => notice.messageKey)).toContain(
      'settings_linux_display_wayland_unavailable',
    )
  })

  it('copies live facts into message params without translating them', () => {
    const fallback = evaluateLinuxSettingsRules(
      facts({
        windowingMode: 'layer-shell',
        displayMode: 'wayland',
        layerShellAvailable: false,
        layerShellReasonKey: 'settings_linux_unavailable_hint',
      }),
    )
    expect(fallback.noticesBySetting.windowingMode?.[0]?.params).toEqual({
      reasonLabelKey: 'settings_linux_unavailable_hint',
    })
  })

  it('keeps the editable map well formed: unique ids, known facts/settings and message keys only', () => {
    const ids = LINUX_SETTINGS_RULES.map((rule) => rule.id)
    expect(new Set(ids).size).toBe(ids.length)

    const factKeys = new Set(Object.keys(facts()))
    for (const rule of LINUX_SETTINGS_RULES) {
      expect(SETTING_KEYS).toContain(rule.settingId)
      expect(rule.notice.messageKey).toMatch(/^settings_/)
      if (rule.notice.action) expect(rule.notice.action.labelKey).toMatch(/^(settings|common)_/)

      for (const condition of [rule.when, rule.not]) {
        for (const [key, values] of Object.entries(condition ?? {})) {
          // Conditions may only reference known facts...
          expect(factKeys).toContain(key)
          // ...and never the `auto` placeholder: rules judge resolved values.
          if (SETTING_KEYS.includes(key as LinuxSettingKey)) {
            expect(values).not.toContain('auto')
          }
        }
      }
    }
    expect(linuxDesktopDefaults('hyprland').windowingMode).toBe('layer-shell')
  })

  it('exposes the desktop defaults through one accessor shared with boot', () => {
    expect(linuxDesktopDefaults('niri')).toEqual({ windowingMode: 'layer-shell', shortcutBackend: 'evdev' })
    expect(linuxDesktopDefaults('xfce')).toEqual({})
    expect(linuxDesktopDefaults('unknown')).toEqual({})
    expect(linuxDesktopDefaults('auto')).toEqual({})
  })

  it('leaves matrix notices without a display action and keeps actions on other settings', () => {
    const unlocked = evaluateLinuxSettingsRules(
      facts({ inputBackend: 'ydotool', displayMode: 'x11', displayLocked: false }),
    )
    expect(unlocked.noticesBySetting.inputBackend?.[0]?.messageKey).toBe('settings_linux_input_wayland_required')
    expect(unlocked.noticesBySetting.inputBackend?.[0]?.action).toBeUndefined()

    const locked = evaluateLinuxSettingsRules(
      facts({ inputBackend: 'ydotool', displayMode: 'x11', displayLocked: true }),
    )
    expect(locked.noticesBySetting.inputBackend?.[0]?.messageKey).toBe('settings_linux_input_wayland_required')
    expect(locked.noticesBySetting.inputBackend?.[0]?.action).toBeUndefined()

    // Actions on other settings are kept even while the display is locked.
    const fallback = evaluateLinuxSettingsRules(
      facts({
        windowingMode: 'layer-shell',
        displayMode: 'wayland',
        layerShellAvailable: false,
        displayLocked: true,
      }),
    )
    expect(fallback.noticesBySetting.windowingMode?.[0]?.action?.kind).toBe('set-setting')
  })

  it('warns when portal shortcuts are selected on X11', () => {
    const result = evaluateLinuxSettingsRules(
      facts({ shortcutBackend: 'portal', displayMode: 'x11', displayLocked: false }),
    )
    expect(result.noticesBySetting.shortcutBackend?.[0]?.messageKey).toBe('settings_linux_shortcuts_wayland_required')
    expect(result.noticesBySetting.shortcutBackend?.[0]?.action).toBeUndefined()

    const locked = evaluateLinuxSettingsRules(
      facts({ shortcutBackend: 'portal', displayMode: 'x11', displayLocked: true }),
    )
    expect(locked.noticesBySetting.shortcutBackend?.[0]?.action).toBeUndefined()
  })

  it('warns that evdev shortcuts are observation-only without a native host', () => {
    const warning = evaluateLinuxSettingsRules(
      facts({ shortcutBackend: 'evdev', nativeWayland: true, nativeOverlay: false }),
    )
    expect(warning.noticesBySetting.shortcutBackend?.[0]?.messageKey).toBe('settings_linux_shortcuts_evdev_unavailable')

    const native = evaluateLinuxSettingsRules(
      facts({ shortcutBackend: 'evdev', nativeWayland: true, nativeOverlay: true }),
    )
    expect(native.noticesBySetting.shortcutBackend).toBeUndefined()

    const x11 = evaluateLinuxSettingsRules(facts({ shortcutBackend: 'evdev' }))
    expect(x11.noticesBySetting.shortcutBackend).toBeUndefined()
  })

  it('warns when the effective shortcut backend is a portal that cannot bind', () => {
    const warning = evaluateLinuxSettingsRules(
      facts({ shortcutBackend: 'portal', displayMode: 'wayland', nativeWayland: true, portalUnavailable: true }),
    )
    expect(warning.noticesBySetting.shortcutBackend?.[0]?.messageKey).toBe(
      'settings_linux_shortcuts_portal_unavailable',
    )

    const explicitEvdev = evaluateLinuxSettingsRules(
      facts({ shortcutBackend: 'evdev', nativeWayland: true, portalUnavailable: true }),
    )
    expect(explicitEvdev.noticesBySetting.shortcutBackend?.[0]?.messageKey).toBe(
      'settings_linux_shortcuts_evdev_unavailable',
    )
  })

  it('defaults Umbriel to layer shell', () => {
    expect(evaluateLinuxSettingsRules(facts({ detectedDesktopEnvironment: 'umbriel' })).defaultsBySetting).toEqual({
      windowingMode: 'layer-shell',
    })
  })
})
