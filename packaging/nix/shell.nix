{ system ? builtins.currentSystem }:
let
  sources = import ./npins;
  pkgs = import sources.nixpkgs { inherit system; };
in
(import ./devshell.nix { inherit pkgs; }).default