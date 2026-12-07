{
  lib,
  pkgs,
  buildNpmPackage,
  nodejs_22,
  electron ? (pkgs.electron_32 or pkgs.electron),
  # Source tree override (the repo root by default). Named `source` rather than
  # `src` because pkgs.callPackage auto-fills `src` from nixpkgs.
  source ? ../..,
}: let
  pname = "scalpel";
  version = (lib.importJSON (source + "/package.json")).version;

  # Run the real Electron binary from a copied dist whose basename is `scalpel`.
  # Electron derives app.isPackaged from that basename, so this is a packaged
  # app (correct resourcesPath and packaged code paths).
  electronDist = pkgs.runCommand "scalpel-electron-dist-${electron.version}" {} ''
    mkdir -p $out
    cp -a ${electron}/libexec/electron/. $out/
    chmod -R u+w $out
    if [ -e $out/.electron-wrapped ]; then
      rm -f $out/electron
      mv $out/.electron-wrapped $out/scalpel
    else
      mv $out/electron $out/scalpel
    fi
  '';

  gsettingsSchemas = lib.concatStringsSep ":" (map (p: "${p}/share/gsettings-schemas/${p.name}") [
    pkgs.gsettings-desktop-schemas
    pkgs.gtk3
    pkgs.gtk4
  ]);

  # project.inlang/settings.json loads the message-format plugin from a CDN.
  # The sandbox has no network; seed the paraglide plugin cache with a pinned
  # copy. The cache key is the hash paraglide derives from the URL.
  paraglidePlugin = pkgs.fetchurl {
    url = "https://cdn.jsdelivr.net/npm/@inlang/plugin-message-format@4/dist/index.js";
    hash = "sha256-4HWYlGjFzgggrAAwBEpkWjyXmYc0ixZXuK9tcWtq1wQ=";
  };
in
  buildNpmPackage {
    inherit pname version;
    src = source;

    npmDepsHash = "sha256-sMeCKABpRN4Y6e0qdwC5tYMonU8Q0eiEIOw4mrNgKAw=";
    makeCacheWritable = true;

    nodejs = nodejs_22;

    # npmConfigHook already runs npm rebuild; skip install scripts there so
    # patch-package and our from-source native builds run in preBuild, in the
    # right order.
    npmRebuildFlags = ["--ignore-scripts"];

    env = {
      ELECTRON_SKIP_BINARY_DOWNLOAD = "1";
      SHARP_IGNORE_GLOBAL_LIBVIPS = "1";
      GYP_DEFINES = "wayland_host=1";
      CFLAGS = "-Wno-error=incompatible-pointer-types";
      CXXFLAGS = "-Wno-error=incompatible-pointer-types";
      # node-gyp 9 (pulled in by the project) still imports distutils, which
      # Python 3.12 removed.
      PYTHON = "${pkgs.python311}/bin/python3";
      npm_config_python = "${pkgs.python311}/bin/python3";
    };

    nativeBuildInputs = with pkgs; [
      gcc
      gnumake
      pkg-config
      python311
      git
      patch
      which
      wayland-scanner
      asar
    ];

    buildInputs = with pkgs; [
      wayland
      libxkbcommon
      libx11
      libxcb
      libxext
      libxfixes
      libxcomposite
      libxdamage
      libxrandr
      libxi
      libxinerama
      libxrender
      libxscrnsaver
      libxtst
      libxt
    ];

    preBuild = ''
      mkdir -p project.inlang/cache/plugins
      cp ${paraglidePlugin} project.inlang/cache/plugins/2sy648wh9sugi
      chmod u+w project.inlang/cache/plugins/2sy648wh9sugi

      node_modules/.bin/patch-package

      # uiohook-napi ships an N-API prebuilt that masks the patched libuiohook
      # source. Rebuild it from source against the Nix Node headers.
      rm -rf node_modules/uiohook-napi/prebuilds
      npm rebuild uiohook-napi --build-from-source

      # Build the N-API addon and the separate overlay-wayland-host executable.
      rm -rf node_modules/electron-overlay-window/prebuilds
      npm rebuild electron-overlay-window --build-from-source
      # The layer-shell host is only built by forks of electron-overlay-window
      # that ship the wayland_host gyp target. Its absence is not fatal: native
      # Wayland falls back to the X11 path.
      if [ -x node_modules/electron-overlay-window/build/Release/overlay-wayland-host ]; then
        echo "overlay-wayland-host: built"
      else
        echo "overlay-wayland-host: not built (X11 fallback)"
      fi
    '';

    installPhase = ''
      runHook preInstall

      npm prune --omit=dev

      # node-gyp leaves build-time helper symlinks into the Nix store. asar
      # rejects links that leave the package, and they are not needed at runtime.
      rm -rf node_modules/*/build/node_gyp_bins
      find node_modules -type l -lname '/nix/store/*' -delete

      # Drop node-gyp's relocatable object files and their scratch dirs. Only
      # build/Release/*.node and overlay-wayland-host are loaded at runtime;
      # shipping the *.o files makes patchelf warn "wrong ELF type" on every
      # one of them during fixup.
      find node_modules -type d -path '*/build/Release/obj*' -prune -exec rm -rf {} +

      # Pack the app the same way electron-builder does: resources/app.asar,
      # with native addons and the Wayland host unpacked for spawning/loading.
      mkdir -p $TMPDIR/app
      cp -a out $TMPDIR/app/out
      cp -a node_modules $TMPDIR/app/node_modules
      cp package.json $TMPDIR/app/package.json

      asar pack $TMPDIR/app $TMPDIR/app.asar \
        --unpack-dir "{node_modules/uiohook-napi,node_modules/electron-overlay-window,node_modules/koffi,node_modules/@koromix,node_modules/@coooookies}"

      mkdir -p $out/bin $out/lib/scalpel
      mkdir -p $out/share/applications $out/share/icons/hicolor/256x256/apps

      cp -a ${electronDist}/. $out/lib/scalpel/
      chmod -R u+w $out/lib/scalpel
      cp $TMPDIR/app.asar $out/lib/scalpel/resources/app.asar
      if [ -d $TMPDIR/app.asar.unpacked ]; then
        cp -a $TMPDIR/app.asar.unpacked $out/lib/scalpel/resources/app.asar.unpacked
      fi
      cp resources/icon.png $out/lib/scalpel/resources/icon.png
      cp resources/icon.ico $out/lib/scalpel/resources/icon.ico

      install -Dm644 resources/icon.png $out/share/icons/hicolor/256x256/apps/scalpel.png
      cat > $out/share/applications/scalpel.desktop <<EOF
      [Desktop Entry]
      Name=Scalpel
      Comment=Path of Exile's First Fourth-Party Tool
      Exec=scalpel %U
      Terminal=false
      Type=Application
      Icon=scalpel
      StartupWMClass=scalpel
      Categories=Game;
      EOF

      cat > $out/bin/scalpel <<'EOF'
      #!${pkgs.runtimeShell}
      export SCALPEL_MANAGED_OZONE=1
      export XDG_SESSION_TYPE="''${XDG_SESSION_TYPE:-x11}"
      export CHROME_DEVEL_SANDBOX="${placeholder "out"}/lib/scalpel/chrome-sandbox"
      export GIO_EXTRA_MODULES="${pkgs.dconf.lib}/lib/gio/modules''${GIO_EXTRA_MODULES:+:$GIO_EXTRA_MODULES}"
      export GDK_PIXBUF_MODULE_FILE="${pkgs.librsvg}/lib/gdk-pixbuf-2.0/2.10.0/loaders.cache"
      export XDG_DATA_DIRS="${gsettingsSchemas}''${XDG_DATA_DIRS:+:$XDG_DATA_DIRS}"
      exec ${placeholder "out"}/lib/scalpel/scalpel --ozone-platform=x11 "$@"
      EOF
      chmod +x $out/bin/scalpel

      runHook postInstall
    '';

    meta = {
      description = "Path of Exile's First Fourth-Party Tool";
      homepage = "https://github.com/scalpelpoe/scalpel";
      license = lib.licenses.agpl3Only;
      mainProgram = "scalpel";
      platforms = ["x86_64-linux"];
    };
  }
