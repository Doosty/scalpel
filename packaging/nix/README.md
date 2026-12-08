# Scalpel (Nix)

Self-contained Nix packaging in this directory. No `flake.nix`/`flake.lock` in the repo
root. Inputs are pinned with npins (`npins/sources.json`), so flake and non-flake
users share one source of truth. x86_64 Linux only.

## Users

Run with one command (any distro with Nix installed):

```sh
nix run github:scalpelpoe/scalpel?dir=packaging/nix
```

From a local checkout:

```sh
nix run ./packaging/nix
```

Classic Nix (flakes disabled):

```sh
nix-build packaging/nix && ./result/bin/scalpel
```

Install into your profile:

```sh
nix profile install github:scalpelpoe/scalpel?dir=packaging/nix
scalpel
```

## GPU

- **NixOS**: uses your host GPU driver (NVIDIA, AMD, Intel).
- **Other distros**: software rendering by default. For hardware acceleration, use
  [NixGL](https://github.com/nix-community/nixGL):

  ```sh
  nix shell github:nix-community/nixGL#nixGLIntel \
    github:scalpelpoe/scalpel?dir=packaging/nix \
    --command nixGLIntel scalpel   # Intel/AMD (Mesa); nixGLNvidia for NVIDIA
  ```

## Troubleshooting

- First run downloads/builds dependencies; later runs are instant.
- GPU persistent-cache warning is harmless.
- `nix: command not found` → install Nix first.

## Developers

```sh
# flakes
nix develop ./packaging/nix
npm ci && npm test
# without entering the shell:
nix develop ./packaging/nix --command npm run dev -- --ozone-platform=wayland

# classic (no flakes) — use shell.nix (directory mode picks default.nix/package)
nix-shell packaging/nix/shell.nix --run "npm ci && npm test && npm run dev -- --ozone-platform=wayland"

# silence harmless nixpkgs deprecation warnings:
nix-shell packaging/nix/shell.nix --extra-deprecated-features "or-as-identifier rec-set-dynamic-attrs"
```

Build the package:

```sh
nix build ./packaging/nix && ./result/bin/scalpel
```

`SCALPEL_HOST_ELECTRON=1` opts into npm's prebuilt Electron + host loader.
The npm workflow now uses Electron 43.9.1. The previous npm Electron 32.3.3
crashed Chromium's GPU process with Mesa 26.3.1; re-test the host loader before
relying on it.

The dev shell and the Nix package both use the main nixpkgs Electron (currently
45.4.1), so the shell matches the packaged app and the host GPU driver.
Electron 44+ made the clipboard API asynchronous; the app still uses the
synchronous clipboard API. `package.json` pins 43.9.1 (the last line with the
sync clipboard API) for the npm workflow, while the Nix Electron 45 build is
ahead of it until the async clipboard refactor lands. Native addons use N-API,
so either Electron version loads.

### Files

- `flake.nix` — thin flake wrapper (no inputs).
- `default.nix` / `shell.nix` — non-flake entry points.
- `package.nix` — the `buildNpmPackage` derivation.
- `devshell.nix` — dev shell definition.
- `npins/sources.json` — pinned nixpkgs.
- `update-hash.sh` — regenerates `npmDepsHash` after dependency changes.

The `default.nix`/`shell.nix` files are adapters over `package.nix`/`devshell.nix`,
so one implementation serves flake and non-flake users.

### Updating pins

```sh
cd packaging/nix
nix-shell -p npins --run "npins update"
```

### Updating npmDepsHash

```sh
./packaging/nix/update-hash.sh
```

Or run the manual **Nix** workflow (`.github/workflows/nix.yml`) from GitHub Actions.
