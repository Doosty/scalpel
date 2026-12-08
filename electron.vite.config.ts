import { isAbsolute, relative, resolve, sep } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import type { Plugin } from 'vite'
import pkg from './package.json'

const TARGET_OSES = ['linux', 'win32', 'darwin'] as const
type TargetOs = (typeof TARGET_OSES)[number]

function isTargetOs(value: string): value is TargetOs {
  return (TARGET_OSES as readonly string[]).includes(value)
}

// CI sets SCALPEL_TARGET_OS so one build only pulls the target OS implementation.
// An unknown value must fail: silently building Linux for a Windows target would
// ship the wrong binary.
const requestedOs = process.env.SCALPEL_TARGET_OS ?? process.platform
if (!isTargetOs(requestedOs)) {
  throw new Error(`SCALPEL_TARGET_OS must be one of ${TARGET_OSES.join(', ')} (got ${requestedOs})`)
}
const targetOs = requestedOs
const platformImpl =
  targetOs === 'win32' ? 'ms-windows/impl' : targetOs === 'darwin' ? 'macos/impl' : 'linux/impl'
// Host-side Linux observability (game mode, Wayland focus) has a neutral stub
// everywhere else, so a non-Linux build never imports the Linux entrypoint.
const hostPlatform = targetOs === 'linux' ? 'platform-runtime/linux' : 'platform-runtime'

const PLATFORM_SRC = resolve(__dirname, 'packages/platform/src')
const LINUX_HOST_IMPL = resolve(__dirname, 'src/main/platform-runtime/linux.ts')

/** Fails a build whose module graph reaches another OS's code. CI builds on
 *  Windows and Linux, so each target proves its own separation. */
function assertPlatformSeparation(target: TargetOs): Plugin {
  const otherOsDirs = target === 'linux' ? ['ms-windows'] : target === 'darwin' ? ['linux', 'ms-windows'] : ['linux']
  const forbidden = [
    ...otherOsDirs.map((dir) => resolve(PLATFORM_SRC, dir)),
    ...(target === 'linux' ? [] : [LINUX_HOST_IMPL]),
  ]
  const hits = new Set<string>()
  return {
    name: 'scalpel-assert-platform-separation',
    apply: 'build',
    moduleParsed(info) {
      const id = info.id.split('?')[0]
      if (!isAbsolute(id)) return
      if (forbidden.some((dir) => id === dir || id.startsWith(dir + sep))) hits.add(id)
    },
    buildEnd() {
      if (hits.size === 0) return
      const label = target === 'linux' ? 'Windows' : target === 'darwin' ? 'Linux or Windows' : 'Linux'
      this.error(
        `target ${target} build includes ${label} code:\n` +
          [...hits].map((id) => `  ${relative(__dirname, id)}`).join('\n'),
      )
    },
  }
}

const resolveAlias = {
  '@shared': resolve(__dirname, 'src/shared'),
  '@main': resolve(__dirname, 'src/main'),
  '@renderer': resolve(__dirname, 'src/renderer/src'),
  // Package-internal alias: compositor dirs use it to make the shared layer
  // they import obvious. Public consumers still import @scalpel/platform.
  '@platform': resolve(__dirname, 'packages/platform/src'),
  '@scalpel/platform/settings': resolve(__dirname, 'packages/platform/src/common/platform-settings.ts'),
  '@scalpel/platform/linux': resolve(__dirname, 'packages/platform/src/linux/index.ts'),
  '#platform-impl': resolve(__dirname, `packages/platform/src/${platformImpl}.ts`),
  '#main-platform': resolve(__dirname, `src/main/${hostPlatform}.ts`),
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ['@scalpel/item-data'] }), assertPlatformSeparation(targetOs)],
    resolve: { alias: resolveAlias },
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/main/index.ts'),
          // utilityProcess child hosting the SMTC natives; forked by
          // handlers/plugin-media.ts (WinRT must stay off the main thread).
          'media-host': resolve(__dirname, 'src/main/handlers/media-host.ts'),
          // worker_thread owning the CapsLock wheel->click mouse hook; started
          // by wheel-click.ts (a blocking Win32 message loop can't share the
          // main thread).
          'wheel-click-worker': resolve(__dirname, 'src/main/wheel-click-worker.ts'),
        },
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias: resolveAlias },
  },
  renderer: {
    resolve: { alias: resolveAlias },
    plugins: [react()],
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
    },
    build: {
      rollupOptions: {
        input: {
          overlay: resolve(__dirname, 'src/renderer/index.html'),
          app: resolve(__dirname, 'src/renderer/app.html'),
          cheatSheetsGrid: resolve(__dirname, 'src/renderer/cheat-sheets-grid.html'),
          cheatSheetPreview: resolve(__dirname, 'src/renderer/cheat-sheet-preview.html'),
          secondaryOverlayCanvas: resolve(__dirname, 'src/renderer/secondary-overlay-canvas.html'),
          whiteboard: resolve(__dirname, 'src/renderer/whiteboard.html'),
          regexRemote: resolve(__dirname, 'src/renderer/regex-remote.html'),
          pinnedZone: resolve(__dirname, 'src/renderer/pinned-zone.html'),
          pluginOverlay: resolve(__dirname, 'src/renderer/plugin-overlay.html'),
          pluginAnnotationOverlay: resolve(__dirname, 'src/renderer/plugin-annotation-overlay.html'),
          radialMenu: resolve(__dirname, 'src/renderer/radial-menu.html'),
        },
      },
    },
  },
})
