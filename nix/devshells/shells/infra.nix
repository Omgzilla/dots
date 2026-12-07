{ pkgs }:

pkgs.mkShell {
  packages = with pkgs; [
    terraform
    ansible
    kubectl
    kubernetes-helm
    awscli2
    jq
    yq-go
  ];
}
