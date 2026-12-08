# @scalpel/platform

Desktop integration for Scalpel's Electron main process. The app reaches the
game window, input, shortcuts, clipboard, pointer and capture only through
`platform()`; adding a desktop is a package change, not an app change. This
package must not import from Scalpel's `src/` or depend on React.

## Layout

```text
packages/platform/src/
  platform-impl.ts           build-selected contract (#platform-impl)
  platform.ts                lazy router; one backend per process, exposed as platform()
  select.ts                  neutral OS detection and fallback backend selection
  boot.ts                    host-facing boot wrapper; policy lives behind #platform-impl
  types.ts                   process/backend contracts (Backend, Traits, InputHook, ...)
  overlay-window-backend.ts  OS-neutral electron-overlay-window backend
  common/                    shared mechanisms; never imports linux/ or ms-windows/
                             (the settings contract it hosts is currently Linux-shaped)
  linux/
    index.ts                 Linux-only public API (@scalpel/platform/linux)
    impl.ts                  Linux PlatformImplementation and settings view
    boot.ts                  Linux boot policy (Ozone, native Wayland, defaults)
    select.ts                compositor/desktop detection and relaunch args
    linux-settings.ts        Platform settings descriptors, defaults and notices
    settings-rules*.ts       editable defaults + compatibility rules
    common/                  Linux-wide mechanisms; never imports a desktop
      x11-xwayland/          X11 overlay support: focus handoff, DIP, transient
    desktops/                desktop adapters, registry and geometry providers
      index.ts               registry: adapters, providers, defaults and game mode
      kde-plasma/ niri/ sway/ umbriel/ hyprland/
  ms-windows/                Windows implementation, admin check, cursor, DIP
  macos/                     macOS implementation
  testing/                   Vitest dispatcher across the three implementations
```

Imports only flow down this tree. Shared code never names a compositor: it asks
the registry for a `LinuxDesktopAdapter` by id. `linux/common` must not import
`linux/desktops`, and desktop adapters must not import each other. A unit test
(`layering.test.ts`) and `scripts/check-import-aliases.mjs` enforce this in CI.
Files under `linux/desktops` import the shared layers through `@platform/...`
(`@platform/common`, `@platform/linux/common`, `@platform/linux/select`,
`@platform/types`), so the layer a compositor uses is visible without resolving
relative paths.

## Build-time OS selection

One OS implementation is compiled into each binary. `electron-vite` reads
`SCALPEL_TARGET_OS` (default: `process.platform`) and aliases:

| Alias | Linux | Windows | macOS |
| --- | --- | --- | --- |
| `#platform-impl` | `linux/impl.ts` | `ms-windows/impl.ts` | `macos/impl.ts` |
| `#main-platform` | `src/main/platform-runtime/linux.ts` | neutral `src/main/platform-runtime.ts` | neutral |

`#platform-impl` supplies services, backend selection, boot policy,
`currentEnv` and the settings view. `#main-platform` supplies the host's
Linux observability (game mode, Wayland focus, resolved backends, bounds
tracking) with neutral answers elsewhere, so host code imports one stable API.
`@scalpel/platform/linux` is the Linux-only public entrypoint; the root barrel
is cross-OS.

Vitest maps both aliases to dispatchers so one process can test all three.
Every production build walks its module graph and fails if the target reaches
another OS's directory (`packages/platform/src/linux` vs `ms-windows`, or the
Linux host entry). Windows and Linux CI builds enforce it.

## Backends

`selectBackend` picks the OS/overlay fallback per process; `platform()` resolves
it lazily. Boot-registered native overlay wins over the router, and
regular-window mode wins over both.

| Backend | Used for | Traits | Window tracking | Capture |
| --- | --- | --- | --- | --- |
| `windows` | Windows | | electron-overlay-window | `desktopCapturer` |
| `macos` | macOS | | electron-overlay-window | `desktopCapturer` |
| `x11` | X11 / XWayland | | electron-overlay-window | `desktopCapturer` |
| `layer-shell` | native Wayland (wlr layer-shell): COSMIC, Niri, Sway, Umbriel, Hyprland | `compositorFocus` | foreign toplevels + adapter geometry | wlr-screencopy |
| `kwin-layer-shell` | KDE Plasma Wayland | `compositorFocus` | KWin DBus scripting bridge | none |
| `window` | regular-window mode | `windowLocal` | electron-overlay-window / Wayland host | Electron |

`compositorFocus` means the compositor owns focus and stacking: hide overlays by
unmapping and hit-test with `trackerPoint()`. `windowLocal` means a normal,
focusable window instead of a click-through overlay; the host app uses it for
layout and input decisions instead of checking backend ids.

KWin has no wlr-foreign-toplevel, screencopy, virtual keyboard or pointer warp.
Its adapter runs a small KWin script over DBus for exact geometry, active-window
state and pointer position, injects keys through `ydotoold`, and reports capture
as unavailable instead of opening an interactive `desktopCapturer` picker.
Starting the overlay does not use a private activation API; hiding it lets KWin
restore the previous toplevel.

## Desktop detection

`linux/select.ts` resolves the desktop from proof, not from names alone:
`XDG_CURRENT_DESKTOP` is frequently unset, generic, or written by a session
manager. Order:

1. Compositor signature variables: `HYPRLAND_INSTANCE_SIGNATURE`,
   `NIRI_SOCKET`, `SWAYSOCK`.
2. Control sockets in `XDG_RUNTIME_DIR`: `niri.wayland-*.sock`,
   `sway-ipc.*.sock`, `hypr/<signature>/.socket.sock`.
3. The Umbriel CLI: `umbriel windows --json` only succeeds against a running
   Umbriel compositor.
4. Session names: `XDG_CURRENT_DESKTOP`, `XDG_SESSION_DESKTOP`,
   `DESKTOP_SESSION`, `KDE_FULL_SESSION`, `KDE_SESSION_VERSION`.
5. Generic `wayland` / `x11` / `unknown`.

Binary existence on `PATH` is deliberately not evidence: a developer machine
commonly has `swaymsg`, `hyprctl`, `niri` and `umbriel` installed at once.
`currentEnv()` resolves the runtime proof once into `PlatformEnv.runtimeDesktop`;
hand-built test envs omit it, so unit tests never probe or spawn a process.

## Platform settings

The Linux settings tab is built entirely inside the package. `linux-settings.ts`
turns saved values plus environment facts into plain descriptors; the renderer
(`PlatformTab.tsx`) only renders them, and `src/main/platform-settings.ts` is the
thin host adapter that maps opaque ids to store keys. Values are shown as
`Auto`/`Detected` with the effective backend, never as translated text in the
package (labels are message keys).

The primary controls are `Scalpel display mode` and `PoE display mode`.
Everything else is in the collapsed **Advanced** section.

| Selector | Values | Auto behaviour | Applies |
| --- | --- | --- | --- |
| Scalpel display mode | `x11`, `wayland` | saved value, default `x11` | restart (Ozone) |
| PoE display mode | `auto`, `detect`, `x11`, `wayland` | `auto` mirrors Scalpel's mode; `detect` uses the live PoE mode | live |
| Desktop environment | `auto` (detected) | detected desktop | live |
| Windowing mode | `auto`, `x11`, `window`, `layer-shell` | adapter default (`layer-shell` where the desktop provides it) | restart |
| Input backend | `auto`, `uiohook`, `ydotool`, `wtype`, `compositor` | X11 → uiohook; native Wayland → ydotool/wtype | live |
| Clipboard backend | `auto`, `wl-clipboard`, `compositor`, `native` | data-control → wl-clipboard → Electron | live |
| Shortcut backend | `auto`, `evdev`, `portal`, `electron` | X11 → Electron; native Wayland → desktop default, else evdev/portal | restart |

The desktop selector is read-only: a manual profile is only offered once its
geometry and overlay paths are verified, so detection drives the adapter and its
Auto defaults. On native Wayland, `auto` windowing falls back to a regular
window when layer-shell is unavailable; on X11 it stays X11. Input `compositor`
uses the overlay host's keyboard (virtual keyboard or uinput) and does not
silently fall back to uIOhook. Clipboard `native` is the explicit Electron
opt-out.

Selectors only offer values the **running** display server can apply. X11 hides
layer-shell and the Wayland-only input/clipboard/portal backends; native Wayland
hides uiohook and Electron shortcuts, and hides `x11` windowing when no X server
is available. A stored value that no longer applies reads as `Auto`; the
renderer cannot write a hidden option because the host validates against the
live descriptor.

While a display-mode change is pending and reachable, the input, clipboard and
shortcut selectors are disabled and their button reads `Restart required` until
the restart; reverting the display selection unlocks them immediately. A display
mode the session cannot reach (Wayland without `WAYLAND_DISPLAY`, X11 without
`DISPLAY`) is warned about instead of locking the backends.

The compatibility matrix in `settings-rules-map.ts` remains the backstop for
stored/legacy values and still explains missing tools:

| Selection | Requires |
| --- | --- |
| Windowing `layer-shell` | native Wayland and a probed layer-shell host |
| Windowing `x11` | an X server (XWayland on Wayland) |
| Input `uiohook` | X11/XWayland |
| Input `ydotool` | native Wayland and a reachable `ydotoold` |
| Input `wtype` | native Wayland and a working `wtype` |
| Input `compositor` | native Wayland and an overlay host with virtual keyboard or uinput |
| Input `auto` with no tool | nothing available; the selector shows `unavailable` |
| Clipboard `wl-clipboard` | native Wayland and installed `wl-copy`/`wl-paste` |
| Clipboard `compositor` | native Wayland and a data-control/overlay clipboard |
| Shortcuts `portal` | native Wayland and a portal that can bind |
| Shortcuts `evdev` | readable `/dev/input`; on Wayland also a native overlay |
| Shortcuts `electron` | X11/XWayland |

The matrix also decides the X11 nudge: only profiles whose Auto default is
`layer-shell` advertise the native overlay, so GNOME, XFCE and generic X11 do
not.

`exactGeometry` is a desktop-adapter trait. KWin gets bounds from its script and
the tiling adapters contribute geometry providers; every other profile keeps the
compositor-agnostic fallback. The X11 hook supplies exact bounds for XWayland
games, and `zwlr-foreign-toplevel`'s `outputs` list names the game's monitor, so
a layer surface can attach to that output's bounds. A native-Wayland game on a
desktop without `exactGeometry` therefore aligns by monitor, not by window: the
desktop selector shows an info notice and a windowed game may be misaligned.
Monitor discovery uses `wl_output` through the overlay host, not compositor IPC;
no `hyprctl`/`swaymsg` equivalent is needed for the fallback.

`PoE display mode` is a warning aid, not a runtime switch: `auto` follows
Scalpel's display mode, while `detect` uses identity-checked live detection
(X11 geometry alone is not trusted on native Wayland).

Notices are rendered under the selector that owns them, with an inline action
where one helps (for example "switch Scalpel to Wayland"). Whole-app state such
as a pending restart uses a banner. The editable matrix lives in
`settings-rules-map.ts`; Auto defaults live on the desktop adapters.

The Advanced section also holds the PoE 1 / PoE 2 window-title overrides:
`Title|appId[,alt]|className|instance`. Plain titles still work; the live
`Current` / `Previous` rows show the last activated titles with a `Copy` button.
Title-only sources (X11 hook, `desktopCapturer`) cannot enforce app-id hints.

Live changes: input, clipboard, desktop and PoE display mode. Windowing mode,
shortcut backend and Scalpel display mode need a relaunch; a real
`--ozone-platform=` flag locks the display selector. Linux defaults and managed
relaunch args are in `linux/boot.ts`.

## Desktop adapters

The registry returns a `LinuxDesktopAdapter`:

- `defaults` — Auto values for the settings tab.
- `geometryProviders()` — exact bounds from compositor IPC.
- `detectGameMode()` — compositor-backed PoE X11/Wayland probe (Hyprland).
- `startFocusTracking()` — focus source for non-layer-shell modes (KWin).
- `layerShell` — probe requirements, tracker, input/feature overrides and focus
  ownership. Absent hooks mean the generic wlr behaviour, so a simple compositor
  only contributes geometry.

KWin is the only adapter with a custom tracker, input path and probe
requirements today. Niri, Sway, Umbriel and Hyprland contribute geometry
providers; Niri also sets `evdev` as its Auto shortcut default, and Hyprland
supplies the game-mode probe, reads its clients from `hyprctl`, and decorates
the shared X11 overlay fallback.

## Input, shortcuts, clipboard

The default hook is uiohook-napi. On native Wayland the package resolves a Linux
override: external `ydotool`/`wtype`, or the layer-shell host's virtual keyboard
when selected explicitly; a Wayland Ozone process never falls back to uIOhook.
Combos go through `InputHook.injectCombo` so batched injections stay ordered.

Exactly one shortcut backend owns an accelerator: Electron `globalShortcut`,
native/standalone evdev, or the GlobalShortcuts portal. `platformShortcuts` is
the neutral delegate (Electron on non-Linux), resolving the implementation per
call. GNOME 48 and newer implement the GlobalShortcuts portal (GNOME 46 and
older do not); the client uses the public portal plus
`org.freedesktop.host.portal.Registry`, so the settings warning reflects a real
bind failure rather than a desktop-name guess.

Clipboard Auto prefers the compositor's data-control selection, then
`wl-copy`/`wl-paste`, then Electron; X11 keeps Electron. Destructuring
`platform().clipboard` does not lock a backend.

Capture is separate from geometry and price check: layer-shell uses
screencopy, the overlay backends use `desktopCapturer`, and KWin reports no
source rather than opening an interactive picker.

## Coordinates

`gameBounds()`, `screenPoint()` and `warpTo()` use Electron DIP; `targetBounds`,
hook pointer events and `trackerPoint()` use tracker space (physical pixels on
X11/Windows). Frames carry their pixel size and `scale`. Convert coordinates
only inside a backend. When `compositorFocus` is set, restore focus before
warping.

The shared `linux/common/wayland/focus-cache.ts` is fed by zwlr foreign-toplevel
or by a compositor adapter (KWin scripting). `isWaylandGameFocused()` and
`onWaylandGameFocusChange()` are the neutral signals used by the app.

## Development and native builds

Run the dev app on native Wayland with:

```sh
npm run dev -- --ozone-platform=wayland
```

The wrapper (`scripts/dev.mjs` + `packages/platform/scripts/dev-ozone.mjs`)
reads the saved display mode when no explicit flag is given and enables
`SCALPEL_DEBUG_LOG`. Useful boot lines: `platform backends effective=...`,
`layer-shell boot ... effective=layer-shell`, `layer-shell tracker attach ...`.

`npm ci` / `npm install` run `scripts/postinstall.js`: generate the gitignored
i18n runtime, apply the `patch-package` patches, rebuild native modules for
Electron, and on Linux force-rebuild patched uiohook and build
`overlay-wayland-host`.

Layer-shell uses a separate host executable because Electron already links its
own Wayland client. Building it needs `wayland-scanner` plus
`wayland-client`/`wayland-cursor`/`xkbcommon` dev packages. Releases ship it in
`app.asar.unpacked`; if it cannot be built, native Wayland falls back to a
regular window.

Temporary dependency: `electron-overlay-window` is pinned to a fork build that
ships the layer-shell host. Upstreaming that host change is the remaining
external dependency.

## Known limitations

- Windows code is preserved under `ms-windows/` and macOS uses the generic
  overlay backend, but neither was tested on this branch.
- Hyprland uses the shared native-Wayland layer-shell backend with `hyprctl`
  geometry and XWayland mode probes; there is no bespoke XWayland overlay
  backend anymore. Its X11 fallback also applies `no_blur`/decoration
  properties to Scalpel's transparent overlay automatically, so no local
  Hyprland window rules are required.
- GNOME, XFCE and other non-layer-shell desktops use X11/XWayland or
  regular-window mode; they do not get the native overlay. COSMIC does expose
  layer-shell and foreign-toplevel, so it uses the generic layer-shell path, but
  it has no geometry IPC yet: XWayland games use the X11 hook and native-Wayland
  games align to the monitor.
- Native layer-shell overlays do not support interactive child popups (native
  `<select>` menus, tooltips).
- KWin has no screencopy capture and no pointer warp, and requires a reachable
  `ydotoold`; it cannot activate a window programmatically.
- Regular-window mode on native Wayland is a normal focusable window, not a
  click-through overlay.

## Verification

```sh
npm run typecheck
npm test
npm run lint   # includes check-import-aliases
npm run build
```

`layering.test.ts` guards the package boundaries; `npm run lint` also enforces
the `@platform/*` alias rules.
