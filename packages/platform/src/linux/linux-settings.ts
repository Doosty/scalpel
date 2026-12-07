import {
  CONCRETE_DESKTOP_IDS,
  isConcreteDesktopPreference,
  PLATFORM_SETTING_IDS,
  type ConcreteDesktopPreference,
  type PlatformDesktopPreference,
} from '../common/platform-settings'
import type {
  PlatformSettingDescriptor,
  PlatformSettingsSection,
  PlatformSettingsView,
  PlatformWindowingMode,
} from '../common/platform-settings'
import {
  currentEnv,
  detectDesktopEnvironment,
  detectOperatingSystem,
  type DesktopEnvironment,
  type OperatingSystem,
} from '../select'
import type { PlatformEnv } from '../types'
import { explicitLinuxDisplayMode, isNativeWayland, toLinuxDisplayMode, type LinuxDisplayMode } from './common/display'
import { getLinuxGameDisplayModeStatus } from './common/game-display-mode'
import {
  defaultLinuxLayerShellCapability,
  type LinuxLayerShellCapability,
  resolveLinuxWindowingMode,
  type LinuxWindowingFacts,
  type LinuxWindowingResolution,
  toLinuxWindowingMode,
} from './common/layer-shell/windowing'
import { linuxCompositorClipboardAvailable } from './common/clipboard'
import { toLinuxClipboardBackend, type LinuxClipboardBackend } from './common/clipboard-backend'
import { toLinuxInputBackend, type LinuxInputBackend } from './common/input-backend'
import { injectionToolAvailable, preferredTool } from './common/key-injection'
import {
  portalShortcutsUnavailable,
  evdevKeyboardsReadable,
  resolveLinuxShortcutBackend,
  toLinuxShortcutBackend,
  type LinuxShortcutBackend,
} from './common/global-shortcuts'
import { nativeOverlayActive, nativeOverlayServices } from './common/native-overlay'
import { hasWaylandClipboardTools } from './common/wayland/clipboard'
import { linuxDesktopHasExactGeometry } from './desktops'
import {
  evaluateLinuxSettingsRules,
  linuxDesktopDefaults,
  type LinuxSettingsFacts,
  type LinuxSettingsRulesResult,
} from './settings-rules'

/** Kept as a named alias so Linux-focused callers/tests remain descriptive. */
export const LINUX_SETTING_IDS = PLATFORM_SETTING_IDS

export type LinuxGameDisplayMode = 'x11' | 'wayland'
export type LinuxGameDisplayModePreference = 'auto' | 'detect' | LinuxGameDisplayMode

export type ConcreteLinuxDesktopPreference = ConcreteDesktopPreference
export type LinuxDesktopPreference = PlatformDesktopPreference

export interface LinuxSettingsInput {
  env?: PlatformEnv
  os?: OperatingSystem
  detectedDesktop?: DesktopEnvironment
  desktopEnvironment?: unknown
  displayMode?: unknown
  /** Absent means "derive from argv", so an explicit flag locks the selector. */
  explicitDisplayMode?: LinuxDisplayMode | undefined
  gameDisplayMode?: unknown
  detectedGameMode?: LinuxGameDisplayMode | null
  windowingMode?: unknown
  inputBackend?: unknown
  clipboardBackend?: unknown
  shortcutBackend?: unknown
  /** Package-injected facts; callers never supply compositor-specific data. */
  nativeWayland?: boolean
  layerShellCapability?: LinuxLayerShellCapability
}

const DISPLAY_LABEL_KEYS: Record<LinuxDisplayMode, string> = {
  x11: 'settings_linux_mode_x11',
  wayland: 'settings_linux_mode_wayland',
}

const DISPLAY_HINT_KEYS: Record<LinuxDisplayMode, string> = {
  x11: 'settings_linux_mode_x11_hint',
  wayland: 'settings_linux_mode_wayland_hint',
}

const GAME_LABEL_KEYS: Record<LinuxGameDisplayMode, string> = {
  x11: 'settings_linux_game_mode_x11',
  wayland: 'settings_linux_game_mode_wayland',
}

const DESKTOP_LABEL_KEYS: Record<ConcreteLinuxDesktopPreference, string> = {
  'kde-plasma': 'settings_linux_desktop_kde',
  hyprland: 'settings_linux_backend_hyprland',
  niri: 'settings_linux_desktop_niri',
  sway: 'settings_linux_desktop_sway',
  umbriel: 'settings_linux_desktop_umbriel',
}

/** Detection is broader than the selectable profiles. Show a truthful label
 *  even for sessions we do not offer as explicit choices. */
const DESKTOP_DETECTED_LABEL_KEYS: Record<DesktopEnvironment, string> = {
  hyprland: DESKTOP_LABEL_KEYS.hyprland,
  kde: 'settings_linux_desktop_kde',
  niri: DESKTOP_LABEL_KEYS.niri,
  sway: DESKTOP_LABEL_KEYS.sway,
  umbriel: DESKTOP_LABEL_KEYS.umbriel,
  cosmic: 'settings_linux_desktop_cosmic',
  gnome: 'settings_linux_desktop_gnome',
  xfce: 'settings_linux_desktop_xfce',
  wayland: 'settings_linux_mode_wayland',
  x11: 'settings_linux_mode_x11',
  unknown: 'settings_linux_desktop_unknown',
}

type ConcreteLinuxWindowingMode = Exclude<PlatformWindowingMode, 'auto'>

const WINDOWING_LABEL_KEYS: Record<ConcreteLinuxWindowingMode, string> = {
  x11: 'settings_linux_backend_portal',
  window: 'settings_linux_backend_window',
  'layer-shell': 'settings_linux_backend_layer_shell',
}

const WINDOWING_HINT_KEYS: Record<ConcreteLinuxWindowingMode, string> = {
  x11: 'settings_linux_backend_desc_portal',
  window: 'settings_linux_backend_desc_window',
  'layer-shell': 'settings_linux_backend_desc_layer_shell',
}

type ConcreteLinuxShortcutBackend = Exclude<LinuxShortcutBackend, 'auto'>
const SHORTCUT_LABEL_KEYS: Record<ConcreteLinuxShortcutBackend, string> = {
  evdev: 'settings_linux_shortcuts_evdev',
  portal: 'settings_linux_shortcuts_portal',
  electron: 'settings_linux_shortcuts_electron',
}
const SHORTCUT_HINT_KEYS: Record<ConcreteLinuxShortcutBackend, string> = {
  evdev: 'settings_linux_shortcuts_desc_evdev',
  portal: 'settings_linux_shortcuts_desc_portal',
  electron: 'settings_linux_shortcuts_desc_electron',
}

type ConcreteLinuxClipboardBackend = Exclude<LinuxClipboardBackend, 'auto'>
const CLIPBOARD_LABEL_KEYS: Record<ConcreteLinuxClipboardBackend, string> = {
  'wl-clipboard': 'settings_linux_clipboard_wl',
  compositor: 'settings_linux_clipboard_compositor',
  native: 'settings_linux_clipboard_native',
}
const CLIPBOARD_HINT_KEYS: Record<ConcreteLinuxClipboardBackend, string> = {
  'wl-clipboard': 'settings_linux_clipboard_desc_wl',
  compositor: 'settings_linux_clipboard_desc_compositor',
  native: 'settings_linux_clipboard_desc_native',
}

/** What actually injects keys: a backend, or nothing on native Wayland
 *  without a working tool. */
type EffectiveLinuxInputBackend = Exclude<LinuxInputBackend, 'auto'> | 'unavailable'
const INPUT_LABEL_KEYS: Record<EffectiveLinuxInputBackend, string> = {
  uiohook: 'settings_linux_input_uiohook',
  ydotool: 'settings_linux_input_ydotool',
  wtype: 'settings_linux_input_wtype',
  compositor: 'settings_linux_input_compositor',
  unavailable: 'settings_linux_input_unavailable',
}
const INPUT_HINT_KEYS: Record<EffectiveLinuxInputBackend, string> = {
  uiohook: 'settings_linux_input_desc_uiohook',
  ydotool: 'settings_linux_input_desc_ydotool',
  wtype: 'settings_linux_input_desc_wtype',
  compositor: 'settings_linux_input_desc_compositor',
  unavailable: 'settings_linux_input_desc_unavailable',
}

/** Values that can actually apply on each display server. X11 ignores the
 *  Wayland tools, and native Wayland cannot use the X11-only paths, so the
 *  selector must not offer them at all. */
const X11_INPUT_BACKENDS: readonly LinuxInputBackend[] = ['auto', 'uiohook']
const WAYLAND_INPUT_BACKENDS: readonly LinuxInputBackend[] = ['auto', 'ydotool', 'wtype', 'compositor']
const X11_CLIPBOARD_BACKENDS: readonly LinuxClipboardBackend[] = ['auto', 'native']
const WAYLAND_CLIPBOARD_BACKENDS: readonly LinuxClipboardBackend[] = ['auto', 'wl-clipboard', 'compositor', 'native']
const X11_SHORTCUT_BACKENDS: readonly LinuxShortcutBackend[] = ['auto', 'evdev', 'electron']
const WAYLAND_SHORTCUT_BACKENDS: readonly LinuxShortcutBackend[] = ['auto', 'evdev', 'portal']

/** Only named desktops we expose in the selector are confident detections. */
const CONFIDENT_DESKTOP_PREFERENCES = new Set<LinuxDesktopPreference>(CONCRETE_DESKTOP_IDS)

/** A stored value that no longer applies on this display server reads Auto. */
function normalizePreference<T extends string>(value: T, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value) ? value : fallback
}

/** Keep only the options the running display server can apply. */
function limitOptions<T extends PlatformSettingDescriptor>(setting: T, allowed: readonly string[]): T {
  return { ...setting, options: setting.options.filter((option) => allowed.includes(option.id)) }
}

export function toLinuxGameDisplayModePreference(value: unknown): LinuxGameDisplayModePreference {
  return value === 'auto' || value === 'detect' || value === 'x11' || value === 'wayland' ? value : 'auto'
}

/** Saved desktop selection. Manual overrides are disabled until each desktop's
 *  geometry and overlay paths are verified, so every stored value reads Auto.
 *  Use `toLinuxDesktopFromEnvironment` for a detected session. */
export function toLinuxDesktopPreference(_value: unknown): LinuxDesktopPreference {
  return 'auto'
}

/** Maps a detected session to the adapter profile that owns its behavior. */
export function toLinuxDesktopFromEnvironment(desktop: DesktopEnvironment): LinuxDesktopPreference {
  if (desktop === 'kde') return 'kde-plasma'
  return isConcreteDesktopPreference(desktop) ? desktop : 'auto'
}

/** The mode the settings UI shows. An explicit launch flag is authoritative;
 *  an app-managed relaunch flag is not, so a pending saved change is visible (and
 *  Auto follows it) before the restart that applies it. */
function selectedDisplayMode(input: LinuxSettingsInput, env: PlatformEnv): LinuxDisplayMode {
  return (
    input.explicitDisplayMode ?? explicitLinuxDisplayMode(env.argv, env.env) ?? toLinuxDisplayMode(input.displayMode)
  )
}

interface GameModeResolution {
  readonly preference: LinuxGameDisplayModePreference
  readonly detected: LinuxGameDisplayMode | null
  readonly selectedMode: LinuxDisplayMode
  readonly appliedMode: LinuxDisplayMode
  readonly effective: LinuxGameDisplayMode | undefined
  readonly mismatch: boolean
  readonly displayLocked: boolean
}

function gameModeResolution(input: LinuxSettingsInput, env: PlatformEnv, nativeWayland: boolean): GameModeResolution {
  const preference = toLinuxGameDisplayModePreference(input.gameDisplayMode)
  // Native trackers push the authoritative live mode. On native Wayland, X11
  // geometry can belong to a launcher borrowing the game title, so only
  // identity-checked compositor sources count as a confident detection.
  const live = getLinuxGameDisplayModeStatus()
  const trustedLive = live.source === 'x11-geometry' && nativeWayland ? null : live.detected
  const detected = input.detectedGameMode ?? trustedLive ?? null
  const selectedMode = selectedDisplayMode(input, env)
  const appliedMode: LinuxDisplayMode = nativeWayland ? 'wayland' : 'x11'
  const effective =
    preference === 'auto' ? selectedMode : preference === 'detect' ? (detected ?? undefined) : preference
  const warningMode = preference === 'auto' ? selectedMode : appliedMode
  return {
    preference,
    detected,
    selectedMode,
    appliedMode,
    effective,
    mismatch: warningMode === 'x11' && effective === 'wayland',
    displayLocked: Boolean(input.explicitDisplayMode ?? explicitLinuxDisplayMode(env.argv, env.env)),
  }
}

interface DesktopResolution {
  readonly selected: LinuxDesktopPreference
  readonly detected: LinuxDesktopPreference
  readonly resolved: ConcreteLinuxDesktopPreference | undefined
  readonly selectedConcrete: ConcreteLinuxDesktopPreference | undefined
  readonly detectedConcrete: ConcreteLinuxDesktopPreference | undefined
  readonly mismatch: boolean
  readonly selectedLabelKey: string | undefined
  readonly detectedLabelKey: string | undefined
  readonly effectiveLabelKey: string
}

function desktopResolution(input: LinuxSettingsInput, env: PlatformEnv): DesktopResolution {
  const detectedEnvironment = input.detectedDesktop ?? detectDesktopEnvironment(env)
  const detected = toLinuxDesktopFromEnvironment(detectedEnvironment)
  const detectedLabelKey = DESKTOP_DETECTED_LABEL_KEYS[detectedEnvironment] ?? 'settings_linux_desktop_unknown'
  const selected = toLinuxDesktopPreference(input.desktopEnvironment)
  const effective = selected === 'auto' ? detected : selected
  const resolved = effective === 'auto' ? undefined : effective
  const selectedConcrete = selected === 'auto' ? undefined : selected
  const detectedConcrete = detected === 'auto' ? undefined : detected
  const mismatch =
    selectedConcrete !== undefined &&
    detectedConcrete !== undefined &&
    CONFIDENT_DESKTOP_PREFERENCES.has(detectedConcrete) &&
    selectedConcrete !== detectedConcrete
  return {
    selected,
    detected,
    resolved,
    selectedConcrete,
    detectedConcrete,
    mismatch,
    selectedLabelKey: selectedConcrete ? DESKTOP_LABEL_KEYS[selectedConcrete] : undefined,
    detectedLabelKey,
    effectiveLabelKey: resolved ? DESKTOP_LABEL_KEYS[resolved] : detectedLabelKey,
  }
}

function displaySetting(
  input: LinuxSettingsInput,
  env: PlatformEnv,
  rules: LinuxSettingsRulesResult,
  appliedMode: LinuxDisplayMode,
): PlatformSettingDescriptor {
  const explicit = input.explicitDisplayMode ?? explicitLinuxDisplayMode(env.argv, env.env)
  const saved = toLinuxDisplayMode(input.displayMode)
  const mode = input.explicitDisplayMode ?? appliedMode
  const selected = selectedDisplayMode(input, env)

  return {
    id: LINUX_SETTING_IDS.displayMode,
    labelKey: 'settings_linux_heading',
    // The selector shows the saved preference, so a change is visible before the
    // restart that applies it. A real launch flag is authoritative and disables it.
    value: selected,
    appliedValue: mode,
    // The saved selection is exactly what a restart will run; `mode` stays the
    // running display server until then.
    restartValue: selected,
    options: [
      { id: 'x11', labelKey: DISPLAY_LABEL_KEYS.x11, hintKey: 'settings_linux_mode_x11_hint' },
      { id: 'wayland', labelKey: DISPLAY_LABEL_KEYS.wayland, hintKey: 'settings_linux_mode_wayland_hint' },
    ],
    availability: explicit ? 'disabled' : 'available',
    hintKey: explicit
      ? 'settings_linux_mode_flag_hint'
      : saved !== mode
        ? 'settings_linux_mode_pending_hint'
        : DISPLAY_HINT_KEYS[mode],
    hintParams: explicit || saved !== mode ? { mode } : undefined,
    errorKey: 'settings_linux_mode_error',
    requiresRestart: true,
    effectiveValue: explicit ?? undefined,
    effectiveLabelKey: explicit ? DISPLAY_LABEL_KEYS[explicit] : undefined,
    notices: rules.noticesBySetting[LINUX_SETTING_IDS.displayMode],
  }
}

function gameModeSetting(game: GameModeResolution, rules: LinuxSettingsRulesResult): PlatformSettingDescriptor {
  return {
    id: LINUX_SETTING_IDS.gameDisplayMode,
    labelKey: 'settings_linux_game_mode_heading',
    value: game.preference,
    appliedValue: game.effective ?? undefined,
    options: [
      {
        id: 'auto',
        labelKey: 'settings_linux_game_mode_auto_scalpel',
        hintKey: 'settings_linux_game_mode_auto_hint',
      },
      {
        id: 'detect',
        labelKey: 'settings_linux_game_mode_detect',
        hintKey: 'settings_linux_game_mode_detect_hint',
        effectiveLabelKey: game.detected ? GAME_LABEL_KEYS[game.detected] : 'settings_linux_game_mode_waiting',
      },
      { id: 'x11', labelKey: GAME_LABEL_KEYS.x11, hintKey: 'settings_linux_game_mode_x11_hint' },
      { id: 'wayland', labelKey: GAME_LABEL_KEYS.wayland, hintKey: 'settings_linux_game_mode_wayland_hint' },
    ],
    availability: 'available',
    hintKey:
      game.preference === 'auto'
        ? 'settings_linux_game_mode_auto_hint'
        : game.preference === 'detect'
          ? 'settings_linux_game_mode_detect_hint'
          : game.preference === 'x11'
            ? 'settings_linux_game_mode_x11_hint'
            : 'settings_linux_game_mode_wayland_hint',
    notices: rules.noticesBySetting[LINUX_SETTING_IDS.gameDisplayMode],
    errorKey: 'settings_linux_game_mode_error',
    effectiveValue: game.effective ?? undefined,
    effectiveLabelKey: game.effective
      ? GAME_LABEL_KEYS[game.effective]
      : game.preference === 'detect'
        ? 'settings_linux_game_mode_waiting'
        : undefined,
  }
}

function desktopSetting(desktop: DesktopResolution, rules: LinuxSettingsRulesResult): PlatformSettingDescriptor {
  return {
    id: LINUX_SETTING_IDS.desktopEnvironment,
    labelKey: 'settings_linux_desktop_heading',
    value: desktop.selected,
    // Read-only until manual overrides can guarantee the geometry and overlay
    // paths they claim. Detection still drives the adapter and defaults.
    options: [
      {
        id: 'auto',
        labelKey: 'settings_linux_desktop_auto',
        hintKey: 'settings_linux_desktop_hint',
        effectiveLabelKey: desktop.detectedLabelKey,
      },
    ],
    availability: 'disabled',
    hintKey: 'settings_linux_desktop_hint',
    appliedValue: desktop.resolved,
    notices: rules.noticesBySetting[LINUX_SETTING_IDS.desktopEnvironment],
    errorKey: 'settings_linux_backend_error',
    effectiveValue: desktop.resolved,
    effectiveLabelKey: desktop.effectiveLabelKey,
  }
}

/** The overlay path preference. `platformDisplayMode` remains authoritative:
 *  incompatibilities and defaults come from the editable rules map, never from
 *  forced Ozone flags or compositor-specific code in the host app. */
function shortcutSetting(
  preference: LinuxShortcutBackend,
  resolved: ConcreteLinuxShortcutBackend,
  auto: ConcreteLinuxShortcutBackend,
  rules: LinuxSettingsRulesResult,
  locked: boolean,
): PlatformSettingDescriptor {
  return {
    id: LINUX_SETTING_IDS.shortcutBackend,
    labelKey: 'settings_linux_shortcuts_heading',
    value: preference,
    appliedValue: resolved,
    options: [
      {
        id: 'auto',
        labelKey: 'settings_linux_shortcuts_auto',
        effectiveLabelKey: SHORTCUT_LABEL_KEYS[auto],
      },
      { id: 'evdev', labelKey: SHORTCUT_LABEL_KEYS.evdev, hintKey: SHORTCUT_HINT_KEYS.evdev },
      { id: 'portal', labelKey: SHORTCUT_LABEL_KEYS.portal, hintKey: SHORTCUT_HINT_KEYS.portal },
      { id: 'electron', labelKey: SHORTCUT_LABEL_KEYS.electron, hintKey: SHORTCUT_HINT_KEYS.electron },
    ],
    availability: locked ? 'disabled' : 'available',
    disabledLabelKey: locked ? 'settings_linux_restart_required' : undefined,
    hintKey: preference === 'auto' ? undefined : SHORTCUT_HINT_KEYS[preference],
    notices: rules.noticesBySetting[LINUX_SETTING_IDS.shortcutBackend],
    errorKey: 'settings_linux_backend_error',
    requiresRestart: true,
    effectiveValue: resolved,
    effectiveLabelKey: SHORTCUT_LABEL_KEYS[resolved],
  }
}

export function resolveLinuxClipboardBackend(
  preference: LinuxClipboardBackend,
  nativeWayland: boolean,
  compositorAvailable = false,
): ConcreteLinuxClipboardBackend {
  if (preference !== 'auto') return preference
  if (nativeWayland && compositorAvailable) return 'compositor'
  return nativeWayland ? 'wl-clipboard' : 'native'
}

function clipboardSetting(
  preference: LinuxClipboardBackend,
  resolved: ConcreteLinuxClipboardBackend,
  auto: ConcreteLinuxClipboardBackend,
  rules: LinuxSettingsRulesResult,
  locked: boolean,
): PlatformSettingDescriptor {
  return {
    id: LINUX_SETTING_IDS.clipboardBackend,
    labelKey: 'settings_linux_clipboard_heading',
    value: preference,
    appliedValue: resolved,
    options: [
      {
        id: 'auto',
        labelKey: 'settings_linux_clipboard_auto',
        effectiveLabelKey: CLIPBOARD_LABEL_KEYS[auto],
      },
      {
        id: 'wl-clipboard',
        labelKey: CLIPBOARD_LABEL_KEYS['wl-clipboard'],
        hintKey: CLIPBOARD_HINT_KEYS['wl-clipboard'],
      },
      {
        id: 'compositor',
        labelKey: CLIPBOARD_LABEL_KEYS.compositor,
        hintKey: CLIPBOARD_HINT_KEYS.compositor,
      },
      { id: 'native', labelKey: CLIPBOARD_LABEL_KEYS.native, hintKey: CLIPBOARD_HINT_KEYS.native },
    ],
    availability: locked ? 'disabled' : 'available',
    disabledLabelKey: locked ? 'settings_linux_restart_required' : undefined,
    hintKey: preference === 'auto' ? undefined : CLIPBOARD_HINT_KEYS[preference],
    notices: rules.noticesBySetting[LINUX_SETTING_IDS.clipboardBackend],
    errorKey: 'settings_linux_backend_error',
    effectiveValue: resolved,
    effectiveLabelKey: CLIPBOARD_LABEL_KEYS[resolved],
  }
}

/** Mirrors the runtime in `native-input.ts`: a native overlay types through its
 *  host (KWin's through ydotoold), and native Wayland without one needs a
 *  working ydotool or wtype. uIOhook is never a native-Wayland fallback. */
export function resolveLinuxInputBackend(
  preference: LinuxInputBackend,
  nativeWayland: boolean,
): EffectiveLinuxInputBackend {
  if (preference !== 'auto') return preference
  if (!nativeWayland) return 'uiohook'
  const overlay = nativeOverlayServices()
  if (overlay) {
    if (overlay.features.ydotoolInput) return 'ydotool'
    // A layer-shell host does not imply a keyboard: some adapters type through
    // ydotool, and a host without virtual keyboard or uinput cannot type.
    if (overlay.features.nativeKeys) return 'compositor'
  }
  return preferredTool('auto') ?? 'unavailable'
}

function inputSetting(
  preference: LinuxInputBackend,
  resolved: EffectiveLinuxInputBackend,
  auto: EffectiveLinuxInputBackend,
  rules: LinuxSettingsRulesResult,
  locked: boolean,
): PlatformSettingDescriptor {
  return {
    id: LINUX_SETTING_IDS.inputBackend,
    labelKey: 'settings_linux_input_heading',
    value: preference,
    appliedValue: resolved,
    options: [
      { id: 'auto', labelKey: 'settings_linux_input_auto', effectiveLabelKey: INPUT_LABEL_KEYS[auto] },
      { id: 'uiohook', labelKey: INPUT_LABEL_KEYS.uiohook, hintKey: INPUT_HINT_KEYS.uiohook },
      { id: 'ydotool', labelKey: INPUT_LABEL_KEYS.ydotool, hintKey: INPUT_HINT_KEYS.ydotool },
      { id: 'wtype', labelKey: INPUT_LABEL_KEYS.wtype, hintKey: INPUT_HINT_KEYS.wtype },
      { id: 'compositor', labelKey: INPUT_LABEL_KEYS.compositor, hintKey: INPUT_HINT_KEYS.compositor },
    ],
    availability: locked ? 'disabled' : 'available',
    disabledLabelKey: locked ? 'settings_linux_restart_required' : undefined,
    hintKey: preference === 'auto' ? undefined : INPUT_HINT_KEYS[preference],
    notices: rules.noticesBySetting[LINUX_SETTING_IDS.inputBackend],
    errorKey: 'settings_linux_backend_error',
    effectiveValue: resolved,
    effectiveLabelKey: INPUT_LABEL_KEYS[resolved],
  }
}

function windowingSetting(
  preference: PlatformWindowingMode,
  resolved: LinuxWindowingResolution,
  auto: LinuxWindowingResolution,
  rules: LinuxSettingsRulesResult,
): PlatformSettingDescriptor {
  return {
    id: LINUX_SETTING_IDS.windowingMode,
    labelKey: 'settings_linux_windowing_heading',
    value: preference,
    appliedValue: resolved.mode,
    options: [
      {
        id: 'auto',
        labelKey: 'settings_linux_backend_auto',
        effectiveLabelKey: WINDOWING_LABEL_KEYS[auto.mode],
      },
      { id: 'x11', labelKey: WINDOWING_LABEL_KEYS.x11, hintKey: WINDOWING_HINT_KEYS.x11 },
      { id: 'window', labelKey: WINDOWING_LABEL_KEYS.window, hintKey: WINDOWING_HINT_KEYS.window },
      {
        id: 'layer-shell',
        labelKey: WINDOWING_LABEL_KEYS['layer-shell'],
        hintKey: WINDOWING_HINT_KEYS['layer-shell'],
      },
    ],
    availability: 'available',
    hintKey: preference === 'auto' ? undefined : WINDOWING_HINT_KEYS[preference],
    notices: rules.noticesBySetting[LINUX_SETTING_IDS.windowingMode],
    errorKey: 'settings_linux_backend_error',
    requiresRestart: true,
    effectiveValue: resolved.mode,
    effectiveLabelKey: WINDOWING_LABEL_KEYS[resolved.mode],
  }
}

/** Builds the data for the Linux tab. All choices are made here, inside the
 *  package; the renderer receives plain descriptors and never probes the OS. */
export function linuxSettingsView(input: LinuxSettingsInput = {}): PlatformSettingsView {
  const env = input.env ?? currentEnv()
  const os = input.os ?? detectOperatingSystem(env)
  if (os !== 'linux') return { available: false, sections: [] }

  const nativeWayland = input.nativeWayland ?? isNativeWayland(env.argv)
  // Capability and compatibility facts follow the display server this process
  // is actually running, not a saved-but-not-yet-applied display preference.
  const activeDisplayMode: LinuxDisplayMode = nativeWayland ? 'wayland' : 'x11'
  const game = gameModeResolution(input, env, nativeWayland)
  const desktop = desktopResolution(input, env)
  const nativeOverlay = nativeOverlayActive()
  const compositorClipboardAvailable = nativeWayland && linuxCompositorClipboardAvailable()
  const capability = input.layerShellCapability ?? defaultLinuxLayerShellCapability()
  const detectedEnvironment = input.detectedDesktop ?? detectDesktopEnvironment(env)
  const wayland = activeDisplayMode === 'wayland'
  const xwaylandAvailable = Boolean(env.env.DISPLAY)
  const waylandSessionAvailable = nativeWayland || Boolean(env.env.WAYLAND_DISPLAY)
  const displayModeSelected = selectedDisplayMode(input, env)
  const displayChangePending = displayModeSelected !== activeDisplayMode
  // Only lock when the pending change can actually be applied; otherwise the
  // user would be stuck with disabled controls until they notice and revert.
  const displayChangeAchievable =
    !displayChangePending || (displayModeSelected === 'wayland' ? waylandSessionAvailable : xwaylandAvailable)
  const backendControlsLocked = displayChangePending && displayChangeAchievable

  const inputOptions = wayland ? WAYLAND_INPUT_BACKENDS : X11_INPUT_BACKENDS
  const clipboardOptions = wayland ? WAYLAND_CLIPBOARD_BACKENDS : X11_CLIPBOARD_BACKENDS
  const shortcutOptions = wayland ? WAYLAND_SHORTCUT_BACKENDS : X11_SHORTCUT_BACKENDS
  const inputPreference = normalizePreference(toLinuxInputBackend(input.inputBackend), inputOptions, 'auto')
  const clipboardPreference = normalizePreference(
    toLinuxClipboardBackend(input.clipboardBackend),
    clipboardOptions,
    'auto',
  )
  const shortcutPreference = normalizePreference(toLinuxShortcutBackend(input.shortcutBackend), shortcutOptions, 'auto')

  // Auto is a best guess derived once from environment detection: the desktop
  // defaults map plus live capability facts. Explicit selections always win,
  // and the user can override any selector — incompatible combinations then
  // surface as inline warnings from the rules below.
  const desktopDefaults = linuxDesktopDefaults(detectedEnvironment)
  const suggestedMode = toLinuxWindowingMode(desktopDefaults.windowingMode)
  // The adapter/defaults model is the single source of truth: only profiles
  // with a layer-shell path get the option and the X11 switch nudge.
  const desktopSupportsLayerShell = suggestedMode === 'layer-shell'
  const windowingOptions: PlatformWindowingMode[] = ['auto']
  if (!wayland || xwaylandAvailable) windowingOptions.push('x11')
  windowingOptions.push('window')
  if (wayland && desktopSupportsLayerShell) windowingOptions.push('layer-shell')
  const effectiveWindowingPreference = normalizePreference(
    toLinuxWindowingMode(input.windowingMode),
    windowingOptions,
    'auto',
  )
  const windowingFacts: LinuxWindowingFacts = {
    displayMode: activeDisplayMode,
    nativeWayland,
    layerShell: capability,
    defaultMode: suggestedMode === 'auto' ? undefined : suggestedMode,
  }
  const resolved = resolveLinuxWindowingMode(effectiveWindowingPreference, windowingFacts)
  const auto = resolveLinuxWindowingMode('auto', windowingFacts)
  // A layer surface needs exact bounds. Profiles without a provider still
  // attach to the game's monitor through foreign-toplevel outputs, but a
  // native-Wayland game in a window would be misaligned; say so instead of
  // pretending the geometry is exact.
  const desktopGeometryApproximate =
    nativeWayland && resolved.mode === 'layer-shell' && !linuxDesktopHasExactGeometry(desktop.resolved)

  const suggestedShortcut = toLinuxShortcutBackend(desktopDefaults.shortcutBackend)
  const evdevReadable = evdevKeyboardsReadable()
  const shortcutFacts = {
    nativeWayland,
    nativeOverlay,
    evdevReadable,
    defaultBackend: suggestedShortcut === 'auto' ? undefined : suggestedShortcut,
  }
  const shortcutResolved = resolveLinuxShortcutBackend(shortcutPreference, shortcutFacts)
  const shortcutAuto = resolveLinuxShortcutBackend('auto', shortcutFacts)

  const clipboardResolved = resolveLinuxClipboardBackend(
    clipboardPreference,
    nativeWayland,
    compositorClipboardAvailable,
  )
  const clipboardAuto = resolveLinuxClipboardBackend('auto', nativeWayland, compositorClipboardAvailable)
  const inputResolved = resolveLinuxInputBackend(inputPreference, nativeWayland)
  const inputAuto = resolveLinuxInputBackend('auto', nativeWayland)

  // Availability facts: the view warns about the selected backend, so it must
  // know what the runtime would actually be able to use on this host.
  const compositorKeyboardAvailable = nativeWayland && nativeOverlayServices()?.features.nativeKeys === true
  const ydotoolAvailable =
    nativeWayland && (inputPreference === 'auto' || inputPreference === 'ydotool') && injectionToolAvailable('ydotool')
  // Auto only uses wtype when ydotool is missing, so probe it only then.
  const wtypeAvailable =
    nativeWayland &&
    (inputPreference === 'wtype' || (inputPreference === 'auto' && !ydotoolAvailable)) &&
    injectionToolAvailable('wtype')
  const wlClipboardSelected = clipboardPreference === 'auto' || clipboardPreference === 'wl-clipboard'
  const wlClipboardAvailable = nativeWayland && wlClipboardSelected && hasWaylandClipboardTools()

  // Rules judge effective backends, never the `auto` placeholder: an Auto
  // choice that resolves to a listed value warns exactly like an explicit one.
  // Windowing is the one exception: an explicit layer-shell that the resolver
  // coerces away must still warn, so an explicit choice feeds the requested mode.
  const facts: LinuxSettingsFacts = {
    displayMode: activeDisplayMode,
    displayModeSelected,
    gameDisplayMode: game.preference,
    desktopEnvironment: desktop.selected,
    detectedDesktopEnvironment: detectedEnvironment,
    windowingMode: effectiveWindowingPreference === 'auto' ? resolved.mode : effectiveWindowingPreference,
    inputBackend: inputResolved,
    clipboardBackend: clipboardResolved,
    shortcutBackend: shortcutResolved,
    nativeWayland,
    nativeOverlay,
    portalUnavailable: portalShortcutsUnavailable(),
    layerShellAvailable: capability.available,
    layerShellReasonKey: capability.reasonKey,
    desktopSupportsLayerShell,
    desktopGeometryApproximate,
    xwaylandAvailable,
    waylandSessionAvailable,
    evdevReadable,
    ydotoolAvailable,
    wtypeAvailable,
    compositorKeyboardAvailable,
    compositorClipboardAvailable,
    wlClipboardAvailable,
    displayLocked: game.displayLocked,
    gameModeMismatch: game.mismatch,
    desktopMismatch: desktop.mismatch,
    selectedDesktopLabelKey: desktop.selectedLabelKey,
    detectedDesktopLabelKey: desktop.detectedLabelKey,
  }
  const rules = evaluateLinuxSettingsRules(facts)

  const primary: PlatformSettingsSection = {
    id: 'display',
    settings: [displaySetting(input, env, rules, activeDisplayMode), gameModeSetting(game, rules)],
  }

  const advanced: PlatformSettingsSection = {
    id: 'advanced',
    labelKey: 'settings_linux_advanced',
    collapsed: true,
    settings: [
      desktopSetting(desktop, rules),
      limitOptions(windowingSetting(effectiveWindowingPreference, resolved, auto, rules), windowingOptions),
      limitOptions(inputSetting(inputPreference, inputResolved, inputAuto, rules, backendControlsLocked), inputOptions),
      limitOptions(
        clipboardSetting(clipboardPreference, clipboardResolved, clipboardAuto, rules, backendControlsLocked),
        clipboardOptions,
      ),
      limitOptions(
        shortcutSetting(shortcutPreference, shortcutResolved, shortcutAuto, rules, backendControlsLocked),
        shortcutOptions,
      ),
    ],
  }

  return {
    available: true,
    sections: [primary, advanced],
    optionValueLabelKey: 'settings_linux_option_value',
    restartNoticeKey: 'settings_linux_restart_notice',
  }
}
