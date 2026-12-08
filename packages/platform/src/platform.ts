import { type ControllerState, controllerTracker } from './common/controller'
import { reportBreadcrumb } from './common/diagnostics'
import type { PlatformImplementation } from './platform-impl'
import { currentEnv } from './select'
import type {
  Backend,
  BackendId,
  BackendServices,
  Clipboard,
  GlobalShortcuts,
  InputHook,
  Platform,
  WindowTracker,
} from './types'
import { createPlatformImplementation } from '#platform-impl'

const bootEnv = currentEnv()
const impl: PlatformImplementation = createPlatformImplementation(bootEnv)

let selected: { id: BackendId; backend: Backend } | null = null

/** Selects the backend on first use. Compositor verification runs a subprocess
 *  and the compositor cannot change underneath a running process. */
function active(): { id: BackendId; backend: Backend } {
  if (selected) return selected
  selected = impl.selectBackend()
  reportBreadcrumb(`platform backend selected id=${selected.id}`, 'debug')
  return selected
}

const backend = (): Backend => active().backend

const sharedServices: BackendServices = impl.services

/** Resolves on use, so a backend can replace a service without forcing the
 *  facade's service objects to be getters that select a backend on access. */
const service = <K extends keyof BackendServices>(key: K): BackendServices[K] =>
  backend().services?.[key] ?? sharedServices[key]

/** Stable delegates. Destructuring them at import time, as the app does, does
 *  not select a backend; the first method call resolves it. */
const input: InputHook = {
  on: (event, listener) => service('input').on(event, listener),
  start: () => service('input').start(),
  stop: () => service('input').stop(),
  keyTap: (key, modifiers) => service('input').keyTap(key, modifiers),
  keyToggle: (key, state) => service('input').keyToggle(key, state),
  injectCombo: (keys) => service('input').injectCombo(keys),
  get holdsKeys() {
    return service('input').holdsKeys
  },
  get seesInjectedKeys() {
    return service('input').seesInjectedKeys
  },
  physicallyHeld: (key) => service('input').physicallyHeld(key),
}

const shortcuts: GlobalShortcuts = {
  register: (accelerator, callback) => service('shortcuts').register(accelerator, callback),
  unregister: (accelerator) => service('shortcuts').unregister(accelerator),
  unregisterAll: () => service('shortcuts').unregisterAll(),
  isRegistered: (accelerator) => service('shortcuts').isRegistered(accelerator),
}

const clipboard: Clipboard = {
  readText: () => service('clipboard').readText(),
  readHTML: () => service('clipboard').readHTML(),
  writeText: (text) => service('clipboard').writeText(text),
  write: (data) => service('clipboard').write(data),
  clear: () => service('clipboard').clear(),
  read: (format) => service('clipboard').read(format),
  readBuffer: (format) => service('clipboard').readBuffer(format),
  readImage: () => service('clipboard').readImage(),
}

/** Every tracker method routes through the selected backend. The controller's
 *  X11 defaults for focus, activation and titles dereference a null xcb
 *  connection on native Wayland and crash the process. Typed without the
 *  controller defaults, so a method missing here is a compile error. */
const trackerMethods: Omit<WindowTracker, ControllerState> = {
  gameBounds: (win) => backend().windowTracker.gameBounds(win),
  attach: (win, titles) => backend().windowTracker.attach(win, titles),
  setTargetTitles: (titles) => backend().windowTracker.setTargetTitles(titles),
  focusTarget: () => backend().windowTracker.focusTarget(),
  activateOverlay: () => backend().windowTracker.activateOverlay(),
  focusOverlay: (win) => backend().windowTracker.focusOverlay(win),
  inputAllowed: () => backend().windowTracker.inputAllowed(),
  overlayWindowOptions: () => backend().windowTracker.overlayWindowOptions(),
  adoptOverlay: (win) => backend().windowTracker.adoptOverlay(win),
  setInputRects: (win, rects) => backend().windowTracker.setInputRects(win, rects),
  beforeOverlayShow: (win, gameTitle) => backend().windowTracker.beforeOverlayShow(win, gameTitle),
}

/** Stable views of the active backend. Holding or destructuring them does not
 *  select a backend; the first call through one does. */
const facade: Platform = {
  get id() {
    return active().id
  },
  traits: {
    get compositorFocus() {
      return backend().traits.compositorFocus
    },
    // Forwarded so host code can stay backend-id agnostic: a window-local
    // backend manages its own focus, click-through and visibility instead of
    // relying on the native tracker.
    get windowLocal() {
      return backend().traits.windowLocal === true
    },
  },
  input,
  shortcuts,
  clipboard,
  capture: {
    captureGame: (opts) => backend().capture.captureGame(opts),
    gameWindowSource: (title) => backend().capture.gameWindowSource(title),
  },
  cursor: {
    screenPoint: () => backend().cursor.screenPoint(),
    trackerPoint: () => backend().cursor.trackerPoint(),
    warpTo: (point) => backend().cursor.warpTo(point),
  },
  // Every backend reports the game window through electron-overlay-window's
  // controller, so its events and target state never select a backend.
  windowTracker: controllerTracker(trackerMethods),
  // The OS implementation decides whether an admin check even exists.
  isElevated: () => impl.isElevated(),
}

/** The platform integration for this process. */
export function platform(): Platform {
  return facade
}
