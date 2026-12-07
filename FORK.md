# Fork notes

`main` of this fork is upstream [`scalpelpoe/scalpel`](https://github.com/scalpelpoe/scalpel)
`main` with the open Linux desktop pull requests merged in, so Linux users get
native Wayland overlays before upstream review finishes.

## What differs from upstream

| Change | Source | Adds |
|---|---|---|
| [#665](https://github.com/scalpelpoe/scalpel/pull/665) | `feat/linux-desktop-support` | Desktop adapters (KDE Plasma, Sway, niri, Umbriel, Hyprland), layer-shell and regular-window overlays, Linux input, shortcut and clipboard backends, the Platform settings tab |
| [#695](https://github.com/scalpelpoe/scalpel/pull/695) | `fix/x11-overlay-wine-pointer-grab` | X11/XWayland: the overlay takes clicks over fullscreen Wine games ([#658](https://github.com/scalpelpoe/scalpel/issues/658)) |
| Fork only | `build(deps)` commit on `main` | `electron-overlay-window` from [the fork's `master`](https://github.com/kristoferssolo/electron-overlay-window/blob/master/FORK.md), which carries the Wayland overlay PRs |

Not merged: #656 (superseded by #665), #663 (continued as #665) and #657
(stacked on #656; #665 has its own KWin adapter).

## Installing

Build from source as in the README (`npm ci`, then `npm run build` and
`npx electron-builder --linux AppImage`). `npm ci` needs `wayland-scanner` and
the `wayland-client`, `wayland-cursor` and `xkbcommon` development packages to
build `overlay-wayland-host`; without them native Wayland is unavailable.

## Using it on Linux

No launch flags are needed. Scalpel relaunches itself with the right Ozone
platform.

- **Default: X11/XWayland.** Works on X11 and on Wayland desktops that run
  XWayland, which is how Proton runs the game by default.
- **Native Wayland with layer-shell overlays.** Set Settings → Platform →
  Scalpel display mode to Wayland and restart. This needs a compositor with
  `wlr-layer-shell`: Sway, niri and KDE Plasma (KWin) have adapters; Hyprland
  uses the generic one and is untested natively. Global hotkeys read
  `/dev/input`, which needs the `input` group; without it Scalpel uses the
  GlobalShortcuts portal where the desktop has one. On KDE Plasma, typing goes
  through `ydotoold`, which must be running.
- GNOME has no layer-shell; native Wayland falls back to a regular window
  there.

## Re-syncing with upstream

1. `git fetch upstream origin`, then branch from `origin/main`.
2. `git merge upstream/main`.
3. For each merged PR above that upstream has merged, drop its row. If
   upstream squashed or reworked it, resolve conflicts in favor of upstream.
4. For each PR still open whose branch moved, merge the branch again.
5. When the overlay window PRs land upstream and upstream's pin includes them,
   resolve `package.json` to upstream's pin and drop the fork-only row.
   Otherwise bump the pin to the overlay window fork's newest `master` or
   release.
6. `npm ci`, `npm run lint`, `npm run format:check`, `npm run build:i18n`,
   `npm run typecheck`, then the tests for the changed areas and
   `npm run build`. The pre-commit hook also runs the full test suite.
7. Fast-forward `main` to the result and push. Never force-push `main`.

When every row is gone, `main` equals upstream again and this file goes.
