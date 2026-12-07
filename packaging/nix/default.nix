{ system ? builtins.currentSystem }:
let
  sources = import ./npins;
  pkgs = import sources.nixpkgs { inherit system; };
in
pkgs.callPackage ./package.nix {
  source = ../..;
}