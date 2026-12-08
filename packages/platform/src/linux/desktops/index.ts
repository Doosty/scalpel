import { currentEnv, detectDesktopEnvironment } from '@platform/linux/select'
import type { DesktopEnvironment } from '@platform/linux/select'
import type { LinuxDesktopAdapter } from '@platform/linux/common/layer-shell/adapter'
import type { WindowGeometryProvider } from '@platform/linux/common/wayland/geometry-provider'
import type { ConcreteLinuxDesktopPreference } from '@platform/linux/linux-settings'
import type { CompositorWindowInfo, PlatformEnv } from '@platform/types'
import { createHyprlandGeometryProvider } from './hyprland/geometry'
import { detectHyprlandGameMode } from './hyprland/game-mode'
import { hyprlandX11Overlay } from './hyprland/x11-overlay'
import { kwinDesktopAdapter } from './kde-plasma/adapter'
import { isKWinSession } from './kde-plasma/support'
import { createNiriGeometryProvider } from './niri/geometry'
import { createSwayGeometryProvider } from './sway/geometry'
import { createUmbrielGeometryProvider } from './umbriel/geometry'

/**
 * Compositor-specific geometry providers. Generic Wayland code receives only
 * this contract, never a compositor CLI or desktop profile branch.
 */
const GEOMETRY_PROVIDERS: Record<
  ConcreteLinuxDesktopPreference,
  (env: PlatformEnv) => readonly WindowGeometryProvider[]
> = {
  // KWin's scripting tracker owns geometry instead of a provider.
  'kde-plasma': () => [],
  hyprland: (env) => [createHyprlandGeometryProvider(env)],
  niri: (env) => [createNiriGeometryProvider(env)],
  sway: (env) => [createSwayGeometryProvider(env)],
  umbriel: () => [createUmbrielGeometryProvider()],
}

export function linuxGeometryProviders(
  desktop?: ConcreteLinuxDesktopPreference,
  env = currentEnv(),
): readonly WindowGeometryProvider[] {
  return desktop ? GEOMETRY_PROVIDERS[desktop](env) : []
}

/**
 * Registry of desktop adapters.
 *
 * Everything above `linux/common` asks this module for a desktop by id instead
 * of importing a compositor directory. A desktop with no special behavior only
 * contributes geometry providers; KWin adds its layer-shell hooks (scripting
 * tracker, ydotool input, ydotoold requirement) through `kde-plasma/adapter`,
 * and tiling desktops keep their Auto defaults and game-mode probes here.
 */
function tilerAdapter(
  desktop?: ConcreteLinuxDesktopPreference,
  extra: Partial<LinuxDesktopAdapter> = {},
): LinuxDesktopAdapter {
  return {
    desktop,
    geometryProviders: () => linuxGeometryProviders(desktop),
    ...(desktop ? { defaults: { windowingMode: 'layer-shell' }, exactGeometry: true } : {}),
    ...extra,
  }
}

/** Exhaustive by design: adding a concrete desktop to the contract fails this
 *  table (and the geometry table above) until it is registered. */
const DESKTOP_ADAPTERS: Record<ConcreteLinuxDesktopPreference, LinuxDesktopAdapter> = {
  'kde-plasma': kwinDesktopAdapter,
  hyprland: tilerAdapter('hyprland', {
    detectGameMode: detectHyprlandGameMode,
    gameModeDetection: 'probe',
    x11Overlay: hyprlandX11Overlay,
  }),
  niri: tilerAdapter('niri', {
    defaults: { windowingMode: 'layer-shell', shortcutBackend: 'evdev' },
  }),
  sway: tilerAdapter('sway', { gameModeDetection: 'live' }),
  umbriel: tilerAdapter('umbriel', { gameModeDetection: 'live' }),
}

/** Adapter for a resolved desktop profile. Never returns null: an unknown or
 *  Auto profile uses the generic adapter with no desktop-specific hooks. */
export function linuxDesktopAdapter(desktop?: ConcreteLinuxDesktopPreference): LinuxDesktopAdapter {
  return desktop ? DESKTOP_ADAPTERS[desktop] : tilerAdapter()
}

/** Adapter for a session detected only as a generic `wayland`/`x11` type.
 *  A compositor adapter can still claim it from its own session markers (KDE
 *  sets `KDE_FULL_SESSION` even when `XDG_CURRENT_DESKTOP` is missing). */
export function linuxDesktopAdapterForSession(env: PlatformEnv): LinuxDesktopAdapter {
  return isKWinSession(env) ? kwinDesktopAdapter : tilerAdapter()
}

/** True when the profile can report exact window bounds for a layer surface.
 *  Without it, native-Wayland games only have the monitor fallback. */
export function linuxDesktopHasExactGeometry(desktop?: ConcreteLinuxDesktopPreference): boolean {
  return linuxDesktopAdapter(desktop).exactGeometry === true
}

/** How this profile can answer the game's display mode. A probe works before
 *  attach; live detection only starts once the geometry tracker sees the game. */
export function linuxDesktopGameModeDetection(desktop?: ConcreteLinuxDesktopPreference): 'probe' | 'live' | undefined {
  const adapter = linuxDesktopAdapter(desktop)
  return adapter.gameModeDetection ?? (adapter.detectGameMode ? 'probe' : undefined)
}

/** Detected-only keys intentionally absent here have no compositor probe. */
const DETECTED_ADAPTERS: Partial<Record<DesktopEnvironment, ConcreteLinuxDesktopPreference>> = {
  kde: 'kde-plasma',
  hyprland: 'hyprland',
  niri: 'niri',
  sway: 'sway',
  umbriel: 'umbriel',
}

function adapterForDetected(desktop: DesktopEnvironment): LinuxDesktopAdapter | undefined {
  const concrete = DETECTED_ADAPTERS[desktop]
  return concrete ? linuxDesktopAdapter(concrete) : undefined
}

/** Compositor-backed game display mode for the PoE warning. Only desktops whose
 *  adapter implements `detectGameMode` answer; everything else returns null. */
export function detectLinuxGameMode(
  titles: readonly string[],
  env: PlatformEnv = currentEnv(),
  windows?: () => readonly CompositorWindowInfo[],
): 'x11' | 'wayland' | null {
  return adapterForDetected(detectDesktopEnvironment(env))?.detectGameMode?.(titles, env, windows) ?? null
}
