/**
 * Compatibility layer for Scalpel windows rendered with `webPreferences.offscreen`
 * and presented as wlr-layer-shell surfaces by electron-overlay-window.
 *
 * Offscreen rendering moves Chromium's frame into a pixel buffer that the
 * Wayland host presents, and every pointer/key event is replayed into the page
 * with `webContents.sendInputEvent`. Two browser features do not survive that
 * trip:
 *
 * 1. A `<select>` opens a native menu owned by the browser process, not a
 *    render widget. No offscreen frame contains it and no replayed pointer
 *    event can reach it, so the control looks dead.
 * 2. An offscreen `RenderWidgetHostView` reports `HasFocus() == false` and its
 *    `Focus()` is a no-op, so Blink suppresses `focus`/`blur`/`focusin`/
 *    `focusout` and `document.hasFocus()` is always false. Focus-driven UI
 *    (search suggestions, validation, the typing gate for global hotkeys)
 *    never sees the focus change.
 *
 * Both are replaced here with DOM implementations. Surface focus comes from the
 * main process over IPC and is exposed to the renderer through the preload API;
 * a JS property override would only affect this isolated world. Only install
 * this when the window really is offscreen: the native paths are correct
 * everywhere else.
 *
 * Flags (set by the layer-shell backend through `additionalArguments`):
 * - `--scalpel-layer-compat`: focus events and the layer focus signal behind
 *   `window.api.overlayHasKeyboardFocus()`.
 * - `--scalpel-layer-select`: in-page `<select>` popups.
 */

import { ipcRenderer } from 'electron'
import { IPC_CHANNELS } from '@shared/contracts/ipc'

const SELECT_OPEN_KEYS = new Set([' ', 'Enter', 'ArrowDown', 'ArrowUp', 'F4'])
const ROW_HEIGHT = 26
const MENU_MIN_WIDTH = 150
const MENU_MAX_HEIGHT = 320
const MENU_MARGIN = 6

interface SelectMenu {
  select: HTMLSelectElement
  popup: HTMLDivElement
  rows: Array<HTMLDivElement | null>
  enabled: number[]
  active: number
  scale: number
}

let menu: SelectMenu | null = null
let typeahead = ''
let typeaheadAt = 0

let installed = false
// True while the layer surface owns seat keyboard focus. layerSurfaceHasFocus
// returns null outside an offscreen layer window.
let surfaceFocused = false
const focusListeners = new Set<(focused: boolean) => void>()

export function layerSurfaceHasFocus(): boolean | null {
  return installed ? surfaceFocused : null
}

export function onLayerSurfaceFocus(listener: (focused: boolean) => void): () => void {
  focusListeners.add(listener)
  return () => focusListeners.delete(listener)
}

function cssVar(name: string, fallback: string): string {
  try {
    const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
    return value || fallback
  } catch {
    return fallback
  }
}

/** Scale of the overlay UI around `element`, from its transformed bounding
 *  box. The overlay panel applies the user's "Overlay scale" as a CSS
 *  transform, so a popup built at 1x would look undersized next to it. */
function elementScale(element: HTMLElement): number {
  if (!element.offsetWidth) return 1
  const ratio = element.getBoundingClientRect().width / element.offsetWidth
  return Number.isFinite(ratio) && ratio > 0.25 ? Math.min(ratio, 3) : 1
}

function isDisabledOption(option: HTMLOptionElement): boolean {
  if (option.disabled) return true
  const group = option.parentElement
  return group instanceof HTMLOptGroupElement && group.disabled
}

function optionLabel(option: HTMLOptionElement): string {
  return option.label || option.text || ''
}

function closeSelectMenu(): void {
  if (!menu) return
  menu.popup.remove()
  menu = null
  typeahead = ''
}

function setActive(next: number): void {
  const current = menu
  if (!current || current.enabled.length === 0) return
  const position = current.enabled.indexOf(next)
  const index = position >= 0 ? position : 0
  current.active = current.enabled[index]
  const hoverBackground = cssVar('--bg-hover', '#2c2c3a')
  const accent = cssVar('--accent', '#c8a96e')
  const text = cssVar('--text', '#e0d8cc')
  current.rows.forEach((row, rowIndex) => {
    if (!row) return
    const selected = rowIndex === current.active
    row.style.background = selected ? hoverBackground : 'transparent'
    row.style.color = rowIndex === current.select.selectedIndex ? accent : text
    row.setAttribute('aria-selected', selected ? 'true' : 'false')
  })
  const activeRow = current.rows[current.active]
  if (activeRow && typeof activeRow.scrollIntoView === 'function') {
    activeRow.scrollIntoView({ block: 'nearest' })
  }
}

function moveActive(delta: number): void {
  const current = menu
  if (!current || current.enabled.length === 0) return
  const index = current.enabled.indexOf(current.active)
  const next = (index + delta + current.enabled.length) % current.enabled.length
  setActive(current.enabled[next])
}

function chooseOption(index: number): void {
  const current = menu
  if (!current) return
  const { select } = current
  const option = select.options[index]
  if (!option || isDisabledOption(option)) return
  closeSelectMenu()
  if (!select.isConnected) return
  select.selectedIndex = index
  select.dispatchEvent(new Event('input', { bubbles: true }))
  select.dispatchEvent(new Event('change', { bubbles: true }))
  select.focus({ preventScroll: true })
}

function buildRows(current: SelectMenu, popup: HTMLDivElement): void {
  const { select, scale } = current
  let lastGroup: HTMLOptGroupElement | null = null
  for (let index = 0; index < select.options.length; index++) {
    const option = select.options[index]
    const group = option.parentElement instanceof HTMLOptGroupElement ? option.parentElement : null
    if (group && group !== lastGroup) {
      const header = document.createElement('div')
      header.textContent = group.label
      header.setAttribute('role', 'presentation')
      header.style.cssText = `padding:${Math.round(4 * scale)}px ${Math.round(8 * scale)}px;font-size:${Math.round(10 * scale)}px;font-weight:700;color:${cssVar('--text-dim', '#9e9480')};text-transform:uppercase;letter-spacing:0.04em;`
      popup.appendChild(header)
    }
    lastGroup = group

    const row = document.createElement('div')
    row.setAttribute('role', 'option')
    row.dataset.optionIndex = String(index)
    row.textContent = optionLabel(option)
    const disabled = isDisabledOption(option)
    row.style.cssText = [
      `padding:${Math.round(4 * scale)}px ${Math.round(8 * scale)}px`,
      `border-radius:${Math.round(4 * scale)}px`,
      `cursor:${disabled ? 'not-allowed' : 'pointer'}`,
      `opacity:${disabled ? '0.4' : '1'}`,
      'white-space:nowrap',
      'overflow:hidden',
      'text-overflow:ellipsis',
      'background:transparent',
    ].join(';')
    row.addEventListener('mousemove', () => {
      if (!disabled) setActive(index)
    })
    row.addEventListener('mousedown', (event) => {
      event.preventDefault()
      if (event.button === 0 && !disabled) chooseOption(index)
    })
    popup.appendChild(row)
    current.rows[index] = row
    if (!disabled) current.enabled.push(index)
  }
}

function positionMenu(current: SelectMenu, rect: DOMRect): void {
  const { popup, scale } = current
  const margin = MENU_MARGIN * scale
  const viewportWidth = window.innerWidth
  const viewportHeight = window.innerHeight
  const width = Math.min(
    Math.max(rect.width, MENU_MIN_WIDTH * scale),
    Math.max(MENU_MIN_WIDTH * scale, viewportWidth - margin * 2),
  )
  popup.style.width = `${width}px`

  popup.style.visibility = 'hidden'
  popup.style.maxHeight = `${MENU_MAX_HEIGHT * scale}px`
  popup.style.top = '0px'
  popup.style.left = '0px'

  const height = popup.offsetHeight
  const spaceBelow = viewportHeight - rect.bottom - margin
  const spaceAbove = rect.top - margin
  const openUp = height > spaceBelow && spaceAbove > spaceBelow
  const available = Math.max(ROW_HEIGHT * scale * 2, (openUp ? spaceAbove : spaceBelow) - margin)
  popup.style.maxHeight = `${Math.min(MENU_MAX_HEIGHT * scale, available)}px`

  const top = openUp ? Math.max(margin, rect.top - Math.min(height, available) - margin) : rect.bottom + margin
  const left = Math.min(Math.max(margin, rect.left), Math.max(margin, viewportWidth - width - margin))
  popup.style.top = `${Math.round(top)}px`
  popup.style.left = `${Math.round(left)}px`
  popup.style.visibility = 'visible'
}

function openSelectMenu(select: HTMLSelectElement): void {
  if (select.disabled || !select.isConnected) return
  // `<select multiple>` / a sized list box already renders inline; there is no
  // separate popup to replace.
  if (select.multiple || select.size > 1) return
  if (menu?.select === select) return
  closeSelectMenu()
  if (select.options.length === 0) return

  const scale = elementScale(select)
  const popup = document.createElement('div')
  popup.setAttribute('role', 'listbox')
  // The menu can jut past the panel. Tagging it makes the overlay's input-rect
  // poll include it, so a passthrough surface keeps the menu clickable.
  popup.setAttribute('data-overlay-input', '')
  popup.style.cssText = [
    'position:fixed',
    'z-index:2147483647',
    'overflow-y:auto',
    'overscroll-behavior:contain',
    `padding:${Math.round(3 * scale)}px`,
    `background:${cssVar('--bg-card-translucent', cssVar('--bg-card', '#23232e'))}`,
    `border:1px solid ${cssVar('--border', 'rgba(56,56,77,.5)')}`,
    `border-radius:${Math.round(6 * scale)}px`,
    `box-shadow:0 ${Math.round(8 * scale)}px ${Math.round(24 * scale)}px rgba(0,0,0,.6)`,
    `color:${cssVar('--text', '#e0d8cc')}`,
    `font-size:${Math.round(12 * scale)}px`,
    'font-family:inherit',
    'text-align:left',
  ].join(';')

  const current: SelectMenu = { select, popup, rows: [], enabled: [], active: select.selectedIndex, scale }
  buildRows(current, popup)
  if (current.enabled.length === 0) return

  const body = document.body ?? document.documentElement
  body.appendChild(popup)
  menu = current
  positionMenu(current, select.getBoundingClientRect())
  setActive(current.enabled.includes(select.selectedIndex) ? select.selectedIndex : current.enabled[0])
  select.focus({ preventScroll: true })
}

function toggleSelectMenu(select: HTMLSelectElement): void {
  if (menu?.select === select) closeSelectMenu()
  else openSelectMenu(select)
}

function handleSelectKeydown(event: KeyboardEvent, target: HTMLSelectElement): void {
  if (menu) return
  if (!SELECT_OPEN_KEYS.has(event.key)) return
  event.preventDefault()
  openSelectMenu(target)
}

function handleMenuKeydown(event: KeyboardEvent): void {
  const current = menu
  if (!current) return
  switch (event.key) {
    case 'ArrowDown':
      event.preventDefault()
      moveActive(1)
      return
    case 'ArrowUp':
      event.preventDefault()
      moveActive(-1)
      return
    case 'PageDown':
      event.preventDefault()
      moveActive(6)
      return
    case 'PageUp':
      event.preventDefault()
      moveActive(-6)
      return
    case 'Home':
      event.preventDefault()
      setActive(current.enabled[0])
      return
    case 'End':
      event.preventDefault()
      setActive(current.enabled[current.enabled.length - 1])
      return
    case 'Enter':
    case ' ':
      event.preventDefault()
      chooseOption(current.active)
      return
    case 'Escape':
      event.preventDefault()
      closeSelectMenu()
      return
    case 'Tab':
      closeSelectMenu()
      return
  }
  if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return
  // Type-ahead, matching the native menu's behaviour for long lists.
  const now = Date.now()
  typeahead = now - typeaheadAt > 600 ? event.key : typeahead + event.key
  typeaheadAt = now
  const needle = typeahead.toLowerCase()
  const start = current.enabled.indexOf(current.active)
  const ordered = [...current.enabled.slice(start), ...current.enabled.slice(0, start)]
  const match = ordered.find((index) => {
    const option = current.select.options[index]
    return option ? optionLabel(option).toLowerCase().startsWith(needle) : false
  })
  if (match !== undefined) {
    event.preventDefault()
    setActive(match)
  }
}

function installSelectFallback(): void {
  const proto = HTMLSelectElement.prototype
  // Defined even where Chromium has no showPicker (tests, older builds), so
  // callers that guard with `?.()` still get the in-page menu.
  try {
    proto.showPicker = function showPicker(this: HTMLSelectElement): void {
      openSelectMenu(this)
    }
  } catch {
    // A non-writable IDL operation leaves the native menu path; the mousedown
    // replacement below still works.
  }

  document.addEventListener(
    'mousedown',
    (event) => {
      const target = event.target
      if (target instanceof HTMLSelectElement) {
        if (event.button !== 0 || target.disabled) return
        // Cancels Chromium's native menu (and the focus change it would make)
        // and replaces it with the in-page list.
        event.preventDefault()
        toggleSelectMenu(target)
        return
      }
      if (menu && target instanceof Node && !menu.popup.contains(target)) closeSelectMenu()
    },
    true,
  )

  document.addEventListener(
    'keydown',
    (event) => {
      if (menu) {
        handleMenuKeydown(event)
        return
      }
      if (event.target instanceof HTMLSelectElement) handleSelectKeydown(event, event.target)
    },
    true,
  )

  document.addEventListener(
    'scroll',
    (event) => {
      if (!menu) return
      if (event.target instanceof Node && menu.popup.contains(event.target)) return
      closeSelectMenu()
    },
    true,
  )

  window.addEventListener('resize', closeSelectMenu)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') closeSelectMenu()
  })
  onLayerSurfaceFocus((focused) => {
    if (!focused) closeSelectMenu()
  })
}

/** Dispatches the focus events an offscreen view never sends. The page keeps a
 *  real `document.activeElement`, so the only missing piece is the event. */
function installSyntheticFocusEvents(): void {
  let lastActive: Element | null = document.activeElement
  let nativeEvents = false
  let scheduled = false

  document.addEventListener(
    'focusin',
    (event) => {
      if (event.isTrusted) nativeEvents = true
    },
    true,
  )

  const sync = (): void => {
    scheduled = false
    if (nativeEvents) return
    const next = document.activeElement
    if (next === lastActive) return
    const previous = lastActive
    lastActive = next
    // The first observation is a baseline, not a focus change: preload runs
    // before parsing, when there is no active element to blur.
    if (!previous) return
    previous.dispatchEvent(new FocusEvent('blur'))
    previous.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    if (next) {
      next.dispatchEvent(new FocusEvent('focus'))
      next.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    }
  }

  const scheduleSync = (): void => {
    if (scheduled) return
    scheduled = true
    setTimeout(sync, 0)
  }

  // Focus is applied as the default action of these events, so look a tick
  // later. Tab moves focus on keydown; clicking moves it on mousedown.
  for (const type of ['mousedown', 'mouseup', 'click', 'keydown', 'keyup'] as const) {
    document.addEventListener(type, scheduleSync, true)
  }
  document.addEventListener('focusout', scheduleSync, true)
  document.addEventListener('focusin', scheduleSync, true)
  document.addEventListener('DOMContentLoaded', scheduleSync)
  window.addEventListener('load', scheduleSync)

  const originalFocus = HTMLElement.prototype.focus
  try {
    HTMLElement.prototype.focus = function focus(this: HTMLElement, options?: FocusOptions): void {
      originalFocus.call(this, options)
      scheduleSync()
    }
  } catch {
    // Not writable on this build; mousedown/keydown still catch the focus move.
  }
  const originalBlur = HTMLElement.prototype.blur
  try {
    HTMLElement.prototype.blur = function blur(this: HTMLElement): void {
      originalBlur.call(this)
      scheduleSync()
    }
  } catch {
    // See focus above.
  }

  // The offscreen view reports HasFocus() == false and its Focus() is a no-op.
  // The layer surface's real keyboard focus arrives over IPC from the main
  // process, because only that side sees the seat's focus events. The renderer
  // reads it through `window.api.overlayHasKeyboardFocus()`; a JS property
  // override here would only affect this isolated world.
  ipcRenderer.on(IPC_CHANNELS.OVERLAY.KEYBOARD_FOCUS_EVENT, (_event, focused: unknown) => {
    const next = focused === true
    if (next === surfaceFocused) return
    surfaceFocused = next
    // Mirror the page-level focus/blur a normal window emits; popover and
    // typing-gate hooks listen for them.
    window.dispatchEvent(new Event(next ? 'focus' : 'blur'))
    for (const listener of focusListeners) listener(next)
    scheduleSync()
  })
}

/** Installs the offscreen compatibility shims. `selects` also replaces native
 *  `<select>` menus, which offscreen rendering cannot present at all. */
export function installLayerShellCompat(options: { selects: boolean }): void {
  if (installed) return
  installed = true
  installSyntheticFocusEvents()
  if (options.selects) installSelectFallback()
}
