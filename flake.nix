{
  description = "KTB desktop launcher for Linux";
  inputs.nixpkgs.url = "github:nixos/nixpkgs/dd3cfcafd3168dacca0c76edcb40f60247041ade";

  outputs = { self, nixpkgs }:
    let
      system = "x86_64-linux";
      pkgs = nixpkgs.legacyPackages.${system};
      hostDir = builtins.getEnv "KTB_HOST_DIR";
      package = pkgs.callPackage ./desktop/packaging/package.nix
        (pkgs.lib.optionalAttrs (hostDir != "") { ktbHost = /. + hostDir; });
    in {
      packages.${system} = { default = package; ktb = package; };
    };
}
