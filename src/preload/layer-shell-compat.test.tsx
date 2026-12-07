// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { IPC_CHANNELS } from '@shared/contracts/ipc'
import {
  installLayerShellCompat,
  layerSurfaceHasFocus,
  onLayerSurfaceFocus,
} from './layer-shell-compat'

const mock = vi.hoisted(() => {
  const keyboardFocusHandlers: Array<(event: unknown, focused: unknown) => void> = []
  const channels: string[] = []
  return {
    keyboardFocusHandlers,
    channels,
    ipcRenderer: {
      on: (channel: string, handler: (event: unknown, focused: unknown) => void): void => {
        channels.push(channel)
        if (channel === 'overlay-keyboard-focus') keyboardFocusHandlers.push(handler)
      },
    },
  }
})

vi.mock('electron', () => ({ ipcRenderer: mock.ipcRenderer }))

const setKeyboardFocus = (focused: boolean): void => {
  for (const handler of mock.keyboardFocusHandlers) handler({}, focused)
}

function makeSelect(options: Array<{ label: string; value?: string; disabled?: boolean }>): HTMLSelectElement {
  const select = document.createElement('select')
  for (const option of options) {
    const element = document.createElement('option')
    element.textContent = option.label
    if (option.value !== undefined) element.value = option.value
    if (option.disabled) element.disabled = true
    select.appendChild(element)
  }
  document.body.appendChild(select)
  return select
}

const rowAt = (index: number): HTMLElement => {
  const row = document.querySelector(`[role="option"][data-option-index="${index}"]`)
  if (!(row instanceof HTMLElement)) throw new Error(`no option row ${index}`)
  return row
}

const press = (
  target: EventTarget,
  type: 'mousedown' | 'keydown',
  init: MouseEventInit & KeyboardEventInit = {},
): Event => {
  const event =
    type === 'mousedown'
      ? new MouseEvent('mousedown', { bubbles: true, cancelable: true, ...init })
      : new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  return event
}

const closeMenu = (): void => {
  press(document.body, 'mousedown')
}

beforeAll(() => {
  installLayerShellCompat({ selects: true })
})

beforeEach(() => {
  closeMenu()
  document.body.innerHTML = ''
})

afterEach(() => {
  document.body.innerHTML = ''
})

describe('in-page select popup', () => {
  it('replaces the native menu on mousedown and marks the press handled', () => {
    const select = makeSelect([
      { label: 'One', value: 'one' },
      { label: 'Two', value: 'two' },
    ])

    const event = press(select, 'mousedown')

    expect(event.defaultPrevented).toBe(true)
    expect(document.querySelector('[role="listbox"]')).not.toBeNull()
    expect(document.querySelectorAll('[role="option"]')).toHaveLength(2)
  })

  it('reports a chosen option through input and change and closes', () => {
    const select = makeSelect([
      { label: 'One', value: 'one' },
      { label: 'Two', value: 'two' },
    ])
    const onChange = vi.fn()
    const onInput = vi.fn()
    select.addEventListener('change', onChange)
    select.addEventListener('input', onInput)

    press(select, 'mousedown')
    press(rowAt(1), 'mousedown')

    expect(select.value).toBe('two')
    expect(select.selectedIndex).toBe(1)
    expect(onInput).toHaveBeenCalledOnce()
    expect(onChange).toHaveBeenCalledOnce()
    expect(document.querySelector('[role="listbox"]')).toBeNull()
  })

  it('opens through showPicker, which buttons in the app call', () => {
    const select = makeSelect([{ label: 'One', value: 'one' }])

    select.showPicker()

    expect(document.querySelector('[role="listbox"]')).not.toBeNull()
  })

  it('does not open for a disabled select or an inline list box', () => {
    const disabled = makeSelect([{ label: 'One', value: 'one' }])
    disabled.disabled = true
    press(disabled, 'mousedown')
    expect(document.querySelector('[role="listbox"]')).toBeNull()

    const multiple = makeSelect([{ label: 'One', value: 'one' }])
    multiple.multiple = true
    press(multiple, 'mousedown')
    expect(document.querySelector('[role="listbox"]')).toBeNull()

    const sized = makeSelect([{ label: 'One', value: 'one' }])
    sized.size = 3
    press(sized, 'mousedown')
    expect(document.querySelector('[role="listbox"]')).toBeNull()
  })

  it('skips disabled options and supports keyboard navigation', () => {
    const select = makeSelect([
      { label: 'One', value: 'one' },
      { label: 'Two', value: 'two', disabled: true },
      { label: 'Three', value: 'three' },
    ])

    press(select, 'mousedown')
    // One is selected initially; ArrowDown must land on Three, not disabled Two.
    press(document, 'keydown', { key: 'ArrowDown' })
    press(document, 'keydown', { key: 'Enter' })

    expect(select.value).toBe('three')
    expect(document.querySelector('[role="listbox"]')).toBeNull()
  })

  it('closes on Escape and on an outside press', () => {
    const select = makeSelect([{ label: 'One', value: 'one' }])

    press(select, 'mousedown')
    press(document, 'keydown', { key: 'Escape' })
    expect(document.querySelector('[role="listbox"]')).toBeNull()

    press(select, 'mousedown')
    press(document.body, 'mousedown')
    expect(document.querySelector('[role="listbox"]')).toBeNull()
  })

  it('reflects options grouped by optgroup without offering the header', () => {
    const select = document.createElement('select')
    const group = document.createElement('optgroup')
    group.label = 'Group A'
    const option = document.createElement('option')
    option.textContent = 'Grouped'
    option.value = 'grouped'
    group.appendChild(option)
    select.appendChild(group)
    document.body.appendChild(select)

    press(select, 'mousedown')

    expect(document.querySelector('[role="listbox"]')?.textContent).toContain('Group A')
    expect(document.querySelectorAll('[role="option"]')).toHaveLength(1)
  })

  it('drives a React controlled select through onChange', async () => {
    function ControlledSelect(): JSX.Element {
      const [value, setValue] = useState('one')
      return (
        <>
          <select value={value} onChange={(event) => setValue(event.target.value)}>
            <option value="one">One</option>
            <option value="two">Two</option>
          </select>
          <output data-testid="value">{value}</output>
        </>
      )
    }

    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    await act(async () => root.render(<ControlledSelect />))
    const select = container.querySelector('select')
    if (!select) throw new Error('select did not render')

    await act(async () => {
      press(select, 'mousedown')
    })
    await act(async () => {
      press(rowAt(1), 'mousedown')
    })

    expect(select.value).toBe('two')
    expect(container.querySelector('[data-testid="value"]')?.textContent).toBe('two')
    await act(async () => root.unmount())
  })
})

describe('offscreen focus compatibility', () => {
  it('subscribes to the keyboard-focus channel the main process sends', () => {
    expect(mock.channels).toContain(IPC_CHANNELS.OVERLAY.KEYBOARD_FOCUS_EVENT)
  })

  it('tracks the keyboard focus the main process reports', () => {
    setKeyboardFocus(false)
    expect(layerSurfaceHasFocus()).toBe(false)
    const listener = vi.fn()
    const off = onLayerSurfaceFocus(listener)

    setKeyboardFocus(true)
    expect(layerSurfaceHasFocus()).toBe(true)
    expect(listener).toHaveBeenLastCalledWith(true)

    const blur = vi.fn()
    window.addEventListener('blur', blur)
    setKeyboardFocus(false)
    expect(layerSurfaceHasFocus()).toBe(false)
    expect(listener).toHaveBeenLastCalledWith(false)
    expect(blur).toHaveBeenCalledOnce()
    off()
  })

  it('dispatches focusin for a programmatic focus, which offscreen Blink omits', async () => {
    const input = document.createElement('input')
    document.body.appendChild(input)
    const focusin = vi.fn()
    document.addEventListener('focusin', focusin)

    input.focus()
    await new Promise((resolve) => setTimeout(resolve, 1))

    expect(document.activeElement).toBe(input)
    expect(focusin).toHaveBeenCalled()
  })
})
