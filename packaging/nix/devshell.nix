{ pkgs }: let
  # Runtime libraries for the Electron window and the native addons.
  mkElectronLibs = p:
    with p; [
      stdenv.cc.cc.lib
      glib
      nspr
      nss
      at-spi2-core
      cups.lib
      dbus.lib
      cairo
      pango
      gtk3
      alsa-lib
      pulseaudio
      libdrm
      libxkbcommon
      wayland
      expat
      libx11
      libxext
      libxfixes
      libxcomposite
      libxdamage
      libxrandr
      libxcursor
      libxi
      libxinerama
      libxrender
      libxscrnsaver
      libxtst
      libxt
      libxcb
      libglvnd
      libgbm
    ];

  electronLibs = mkElectronLibs pkgs;

  # Headers for native addon rebuilds.
  nativeHeaders = with pkgs; [
    wayland.dev
    libxkbcommon.dev
    xorgproto
    libx11.dev
    libxext.dev
    libxfixes.dev
    libxcomposite.dev
    libxdamage.dev
    libxrandr.dev
    libxcursor.dev
    libxi.dev
    libxinerama.dev
    libxrender.dev
    libxcb.dev
    libxcb-wm.dev
  ];

  electronLibraryPath = pkgs.lib.makeLibraryPath electronLibs;
  electronRuntimePath = electronLibraryPath;

  electronRuntime = pkgs.runCommand "scalpel-electron-${pkgs.electron.version}" {} ''
    mkdir -p $out/libexec/electron
    # Electron's nixpkgs layout changed: older wrappers expose the real binary
    # as .electron-wrapped, current ones ship it as electron.
    if [ -e ${pkgs.electron}/libexec/electron/.electron-wrapped ]; then
      cp ${pkgs.electron}/libexec/electron/.electron-wrapped $out/libexec/electron/electron
    else
      cp ${pkgs.electron}/libexec/electron/electron $out/libexec/electron/electron
    fi
    for entry in ${pkgs.electron}/libexec/electron/*; do
      name=$(basename "$entry")
      if [ "$name" = electron ] || [ "$name" = .electron-wrapped ]; then continue; fi
      ln -s "$entry" "$out/libexec/electron/$name"
    done
  '';

  gsettingsSchemas = pkgs.lib.concatStringsSep ":" (map (p: "${p}/share/gsettings-schemas/${p.name}") [
    pkgs.gsettings-desktop-schemas
    pkgs.gtk3
    pkgs.gtk4
  ]);

  electronExec = pkgs.writeShellScriptBin "scalpel-electron" ''
    unset LD_LIBRARY_PATH
    export LD_LIBRARY_PATH="${electronRuntimePath}"
    export CHROME_DEVEL_SANDBOX="${electronRuntime}/libexec/electron/chrome-sandbox"
    export GIO_EXTRA_MODULES="${pkgs.dconf.lib}/lib/gio/modules''${GIO_EXTRA_MODULES:+:$GIO_EXTRA_MODULES}"
    export GDK_PIXBUF_MODULE_FILE="${pkgs.librsvg}/lib/gdk-pixbuf-2.0/2.10.0/loaders.cache"
    export XDG_DATA_DIRS="${gsettingsSchemas}''${XDG_DATA_DIRS:+:$XDG_DATA_DIRS}"
    exec ${electronRuntime}/libexec/electron/electron "$@"
  '';

  commonShell = pkgs.mkShell {
    nativeBuildInputs = with pkgs; [
      nodejs_22
      gcc
      gnumake
      pkg-config
      python311
      git
      patch
      which
      bash
      cacert
      wrapGAppsHook3
      wayland-scanner
    ];

    buildInputs = electronLibs ++ nativeHeaders;

    shellHook = ''
      export LD_LIBRARY_PATH="${electronLibraryPath}''${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"

      if [ "''${SCALPEL_HOST_ELECTRON:-0}" = "1" ]; then
        unset ELECTRON_EXEC_PATH
        electron_info="npm prebuilt (host loader)"
      else
        export ELECTRON_EXEC_PATH="${electronExec}/bin/scalpel-electron"
        electron_info="nix ${pkgs.electron.version}"
      fi

      echo
      echo "  scalpel dev shell"
      echo "    node      $(node --version)"
      echo "    npm       $(npm --version)"
      echo "    python    $(python --version 2>&1 | cut -d' ' -f2)"
      echo "    electron  $electron_info"
      echo
    '';
  };
in {
  default = commonShell;
  npm-electron = commonShell;

  npm-electron-opencode = commonShell.overrideAttrs (old: {
    packages = (old.packages or []) ++ [pkgs.opencode pkgs.opencode-desktop];
    shellHook = (old.shellHook or "") + "\nopencode --version";
  });
}