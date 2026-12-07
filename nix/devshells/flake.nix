{
  description = "Development and infrastructure environments";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";
  };

  outputs = { nixpkgs, ... }:
    let
      systems = [
        "aarch64-darwin"
        "x86_64-darwin"
        "aarch64-linux"
        "x86_64-linux"
      ];
    in {
      devShells = nixpkgs.lib.genAttrs systems (system:
        let
          pkgs = import nixpkgs { inherit system; };

          mkShell = file: import file { inherit pkgs; };
        in {
          network = mkShell ./shells/network.nix;
          infra   = mkShell ./shells/infra.nix;
          go      = mkShell ./shells/go.nix;
          python  = mkShell ./shells/python.nix;
          web     = mkShell ./shells/web.nix;
        });
    };
}
