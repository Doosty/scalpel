{ system ? builtins.currentSystem }:
let
  sources = import ./npins;
  pkgs = import sources.nixpkgs { inherit system; };
  electronPkgs = import sources.nixpkgs-electron {
    inherit system;
    config.permittedInsecurePackages = [ "electron-32.3.3" ];
  };
in
(import ./devshell.nix { inherit pkgs electronPkgs; }).default