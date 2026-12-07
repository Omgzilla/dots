{ pkgs }:

pkgs.mkShell {
  packages = with pkgs; [
    opentofu
    awscli2
    yq-go
  ];
}
