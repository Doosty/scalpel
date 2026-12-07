{
  pkgs,
  electronPkgs,
}: let
  # Prefer the new top-level attribute names (nixpkgs unstable) and fall back
  # to the xorg set for the older electron pin (nixos-24.11). This avoids the
  # "xorg package set has been deprecated" warnings on unstable.
  getX = p: nixName: xorgName:
    if builtins.hasAttr nixName p
    then p.${nixName}
    else p.xorg.${xorgName};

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
      (getX p "libx11" "libX11")
      (getX p "libxext" "libXext")
      (getX p "libxfixes" "libXfixes")
      (getX p "libxcomposite" "libXcomposite")
      (getX p "libxdamage" "libXdamage")
      (getX p "libxrandr" "libXrandr")
      (getX p "libxcursor" "libXcursor")
      (getX p "libxi" "libXi")
      (getX p "libxinerama" "libXinerama")
      (getX p "libxrender" "libXrender")
      (getX p "libxscrnsaver" "libXScrnSaver")
      (getX p "libxtst" "libXtst")
      (getX p "libxt" "libXt")
      (getX p "libxcb" "libxcb")
      libglvnd
    ]
    ++ p.lib.optional (p ? libgbm) p.libgbm;

  electronLibs = mkElectronLibs pkgs;
  electronRuntimeLibs = mkElectronLibs electronPkgs;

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
  electronRuntimePath = electronPkgs.lib.makeLibraryPath electronRuntimeLibs;

  electronRuntime = pkgs.runCommand "scalpel-electron-${electronPkgs.electron_32.version}" {} ''
    mkdir -p $out/libexec/electron
    cp ${electronPkgs.electron_32}/libexec/electron/.electron-wrapped $out/libexec/electron/electron
    for entry in ${electronPkgs.electron_32}/libexec/electron/*; do
      name=$(basename "$entry")
      if [ "$name" = electron ]; then continue; fi
      ln -s "$entry" "$out/libexec/electron/$name"
    done
  '';

  gsettingsSchemas = pkgs.lib.concatStringsSep ":" (map (p: "${p}/share/gsettings-schemas/${p.name}") [
    electronPkgs.gsettings-desktop-schemas
    electronPkgs.gtk3
    electronPkgs.gtk4
  ]);

  electronExec = pkgs.writeShellScriptBin "scalpel-electron" ''
    unset LD_LIBRARY_PATH
    export LD_LIBRARY_PATH="${electronRuntimePath}"
    export CHROME_DEVEL_SANDBOX="${electronRuntime}/libexec/electron/chrome-sandbox"
    export GIO_EXTRA_MODULES="${electronPkgs.dconf.lib}/lib/gio/modules''${GIO_EXTRA_MODULES:+:$GIO_EXTRA_MODULES}"
    export GDK_PIXBUF_MODULE_FILE="${electronPkgs.librsvg}/lib/gdk-pixbuf-2.0/2.10.0/loaders.cache"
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
        electron_info="nix ${electronPkgs.electron_32.version}"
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