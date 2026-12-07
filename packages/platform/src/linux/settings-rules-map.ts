import { isConcreteDesktopPreference, type ConcreteDesktopPreference } from '../common/platform-settings'
import { linuxDesktopAdapter } from './desktops'
import type {
  LinuxDesktopDefaults,
  LinuxDesktopKey,
  LinuxSettingsCondition,
  LinuxSettingsNoticeRule,
  LinuxSettingKey,
} from './settings-rules'

/** Defaults for detected keys that have no adapter. A generic Wayland session is
 *  assumed to be a wlroots-style compositor with layer-shell (the probe still
 *  decides). Desktops without a layer-shell path contribute no default, so Auto
 *  resolves to X11 on X11 and a regular window on Wayland. */
const GENERIC_LINUX_DESKTOP_DEFAULTS: Partial<Record<LinuxDesktopKey, LinuxDesktopDefaults>> = {
  // COSMIC (Smithay) implements wlr-layer-shell and foreign-toplevel, so the
  // generic layer-shell path applies; it has no geometry IPC of its own, so the
  // X11 hook / monitor fallback supplies bounds.
  cosmic: { windowingMode: 'layer-shell' },
  wayland: { windowingMode: 'layer-shell' },
}

function concreteDesktop(id: string): ConcreteDesktopPreference | null {
  return isConcreteDesktopPreference(id) ? id : null
}

/** Auto defaults for a desktop profile. The single accessor used by boot and
 *  the settings view, so the two can never diverge. A concrete profile's values
 *  come from its adapter; detected-only keys use the generic map. Manual
 *  selection is disabled, so the detected profile supplies these defaults. */
export function linuxDesktopDefaults(desktop: LinuxDesktopKey): LinuxDesktopDefaults {
  const concrete = concreteDesktop(desktop === 'kde' ? 'kde-plasma' : desktop)
  return {
    ...(GENERIC_LINUX_DESKTOP_DEFAULTS[desktop] ?? {}),
    ...(concrete ? (linuxDesktopAdapter(concrete).defaults ?? {}) : {}),
  }
}

/** Compatibility matrix: selecting one of `values` for `settingId` is only
 *  compatible while the environment satisfies `requires`; otherwise the
 *  setting gets a warning notice. Add new backend/environment combinations
 *  here — one entry — instead of hand-writing `when`/`not` rule pairs.
 *
 *  The settings view normally hides values the running display server cannot
 *  apply; these entries remain the backstop for stored/legacy values and for
 *  programmatic callers. Entries never list `auto`: the view feeds resolved
 *  values into the rules, so an Auto choice that lands on a listed value warns
 *  exactly like an explicit one. */
interface LinuxCompatibilityEntry {
  readonly settingId: LinuxSettingKey
  readonly values: readonly string[]
  /** Environment facts that must hold for these values to work. */
  readonly requires: LinuxSettingsCondition
  readonly messageKey: string
}

const COMPATIBILITY_MATRIX: readonly LinuxCompatibilityEntry[] = [
  {
    settingId: 'windowingMode',
    values: ['layer-shell'],
    requires: { displayMode: ['wayland'] },
    messageKey: 'settings_linux_windowing_wayland_required',
  },
  {
    settingId: 'shortcutBackend',
    values: ['portal'],
    requires: { displayMode: ['wayland'] },
    messageKey: 'settings_linux_shortcuts_wayland_required',
  },
  {
    settingId: 'clipboardBackend',
    values: ['wl-clipboard', 'compositor'],
    requires: { displayMode: ['wayland'] },
    messageKey: 'settings_linux_clipboard_wayland_required',
  },
  {
    settingId: 'inputBackend',
    values: ['wtype', 'ydotool', 'compositor'],
    requires: { displayMode: ['wayland'] },
    messageKey: 'settings_linux_input_wayland_required',
  },
]

function compatibilityRules(): LinuxSettingsNoticeRule[] {
  return COMPATIBILITY_MATRIX.map((entry) => ({
    id: `${entry.settingId}:${entry.values.join('|')}`,
    when: { [entry.settingId]: entry.values },
    // Fire unless the required environment holds.
    not: entry.requires,
    settingId: entry.settingId,
    notice: { messageKey: entry.messageKey, tone: 'warn' },
  }))
}

/** Rules that don't fit the matrix: cross-setting state, runtime probe results,
 *  and fallbacks. Keep this list short; backend/environment combinations
 *  belong in the matrix above. */
const STATE_RULES: readonly LinuxSettingsNoticeRule[] = [
  {
    id: 'game-mode-wayland-on-x11',
    when: { gameModeMismatch: [true] },
    settingId: 'gameDisplayMode',
    notice: {
      messageKey: 'settings_linux_game_mode_mismatch',
      tone: 'warn',
    },
  },
  {
    id: 'game-mode-detection-live-only',
    when: { gameModeDetectionLiveOnly: [true], gameDisplayMode: ['detect'] },
    settingId: 'gameDisplayMode',
    notice: {
      messageKey: 'settings_linux_game_mode_live_detection',
      tone: 'info',
    },
  },
  {
    id: 'game-mode-detection-unavailable',
    when: { gameModeDetectionAvailable: [false], waylandSessionAvailable: [true] },
    settingId: 'gameDisplayMode',
    notice: {
      messageKey: 'settings_linux_game_mode_detection_unavailable',
      tone: 'info',
    },
  },
  {
    id: 'desktop-geometry-approximate',
    when: { desktopGeometryApproximate: [true] },
    settingId: 'desktopEnvironment',
    notice: {
      messageKey: 'settings_linux_desktop_geometry_approximate',
      tone: 'info',
    },
  },
  {
    id: 'desktop-without-layer-shell',
    when: { nativeWayland: [true], desktopSupportsLayerShell: [false] },
    settingId: 'desktopEnvironment',
    notice: {
      messageKey: 'settings_linux_desktop_no_layer_shell',
      tone: 'info',
    },
  },
  {
    id: 'layer-shell-host-unavailable',
    when: { windowingMode: ['layer-shell'], layerShellAvailable: [false] },
    // The facts carry the requested mode for an explicit layer-shell choice, so
    // this is reachable on X11. There the display-required notice is the right
    // one: switching windowing to a regular window would not help.
    not: { displayMode: ['x11'] },
    settingId: 'windowingMode',
    notice: {
      messageKey: 'settings_linux_backend_fallback',
      params: { reasonLabelKey: 'settings_linux_unavailable_hint' },
      tone: 'warn',
      action: {
        kind: 'set-setting',
        settingId: 'windowingMode',
        value: 'window',
        labelKey: 'settings_linux_backend_window',
      },
    },
    paramsFromFacts: { reasonLabelKey: 'layerShellReasonKey' },
  },
  {
    id: 'layer-shell-suggested-on-x11',
    // Judge the selection, not the running mode: switching to X11 on a
    // layer-shell desktop should surface the nudge before the restart, and
    // selecting Wayland should hide it just as early.
    when: { displayModeSelected: ['x11'], desktopSupportsLayerShell: [true] },
    settingId: 'displayMode',
    notice: {
      messageKey: 'settings_linux_display_layer_shell_suggested',
      tone: 'info',
    },
  },
  {
    id: 'portal-shortcuts-cannot-bind',
    when: {
      shortcutBackend: ['portal'],
      nativeWayland: [true],
      portalUnavailable: [true],
    },
    settingId: 'shortcutBackend',
    notice: {
      messageKey: 'settings_linux_shortcuts_portal_unavailable',
      tone: 'warn',
    },
  },
  {
    id: 'evdev-shortcuts-unavailable',
    when: { shortcutBackend: ['evdev'], nativeWayland: [true], nativeOverlay: [false] },
    settingId: 'shortcutBackend',
    notice: {
      messageKey: 'settings_linux_shortcuts_evdev_unavailable',
      tone: 'warn',
    },
  },
  {
    id: 'evdev-shortcuts-unreadable',
    when: { shortcutBackend: ['evdev'], evdevReadable: [false] },
    settingId: 'shortcutBackend',
    notice: {
      messageKey: 'settings_linux_shortcuts_evdev_unreadable',
      tone: 'warn',
    },
  },
  {
    id: 'electron-shortcuts-on-wayland',
    when: { shortcutBackend: ['electron'], nativeWayland: [true] },
    settingId: 'shortcutBackend',
    notice: {
      messageKey: 'settings_linux_shortcuts_electron_wayland',
      tone: 'warn',
    },
  },
  {
    id: 'uiohook-on-wayland',
    when: { inputBackend: ['uiohook'], nativeWayland: [true] },
    settingId: 'inputBackend',
    notice: {
      messageKey: 'settings_linux_input_uiohook_wayland',
      tone: 'warn',
    },
  },
  {
    id: 'ydotool-unavailable',
    when: { inputBackend: ['ydotool'], nativeWayland: [true], ydotoolAvailable: [false] },
    settingId: 'inputBackend',
    notice: {
      messageKey: 'settings_linux_input_ydotool_unavailable',
      tone: 'warn',
    },
  },
  {
    id: 'wtype-unavailable',
    when: { inputBackend: ['wtype'], nativeWayland: [true], wtypeAvailable: [false] },
    settingId: 'inputBackend',
    notice: {
      messageKey: 'settings_linux_input_wtype_unavailable',
      tone: 'warn',
    },
  },
  {
    id: 'wtype-cannot-hold-modifiers',
    when: { inputBackend: ['wtype'], nativeWayland: [true], wtypeAvailable: [true] },
    settingId: 'inputBackend',
    notice: {
      messageKey: 'settings_linux_input_wtype_warning',
      tone: 'info',
    },
  },
  {
    id: 'compositor-input-unavailable',
    when: { inputBackend: ['compositor'], nativeWayland: [true], compositorKeyboardAvailable: [false] },
    settingId: 'inputBackend',
    notice: {
      messageKey: 'settings_linux_input_compositor_unavailable',
      tone: 'warn',
    },
  },
  {
    id: 'input-backend-unavailable',
    when: { inputBackend: ['unavailable'] },
    settingId: 'inputBackend',
    notice: {
      messageKey: 'settings_linux_input_no_backend',
      tone: 'warn',
    },
  },
  {
    id: 'wl-clipboard-unavailable',
    when: { clipboardBackend: ['wl-clipboard'], nativeWayland: [true], wlClipboardAvailable: [false] },
    settingId: 'clipboardBackend',
    notice: {
      messageKey: 'settings_linux_clipboard_wl_unavailable',
      tone: 'warn',
    },
  },
  {
    id: 'compositor-clipboard-unavailable',
    when: {
      clipboardBackend: ['compositor'],
      nativeWayland: [true],
      compositorClipboardAvailable: [false],
    },
    settingId: 'clipboardBackend',
    notice: {
      messageKey: 'settings_linux_clipboard_compositor_unavailable',
      tone: 'warn',
    },
  },
  {
    id: 'x11-mode-without-xwayland',
    when: { displayModeSelected: ['x11'], xwaylandAvailable: [false] },
    settingId: 'displayMode',
    notice: {
      messageKey: 'settings_linux_display_xwayland_missing',
      tone: 'warn',
    },
  },
  {
    id: 'wayland-session-unavailable',
    when: { displayModeSelected: ['wayland'], waylandSessionAvailable: [false] },
    settingId: 'displayMode',
    notice: {
      messageKey: 'settings_linux_display_wayland_unavailable',
      tone: 'warn',
    },
  },
]

/** Add/edit compatibility entries in the matrix above. The evaluator in
 *  `settings-rules.ts` is the only logic; messages live in `messages/*.json`. */
export const LINUX_SETTINGS_RULES: readonly LinuxSettingsNoticeRule[] = [...compatibilityRules(), ...STATE_RULES]
