{
  description = "Scalpel Electron development shell and package";

  outputs = { self }:
    let
      systems = [ "x86_64-linux" ];
      forAllSystems = f:
        builtins.listToAttrs (map (system: { name = system; value = f system; }) systems);
    in {
      packages = forAllSystems (system: {
        default = import ./default.nix { inherit system; };
        scalpel = import ./default.nix { inherit system; };
      });

      devShells = forAllSystems (system: {
        default = import ./shell.nix { inherit system; };
      });

      apps = forAllSystems (system: {
        default = {
          type = "app";
          program = "${self.packages.${system}.default}/bin/scalpel";
        };
      });

      checks = forAllSystems (system: {
        default = self.packages.${system}.default;
      });
    };
}