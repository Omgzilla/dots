{ ... }:

{
  nix-homebrew = {
    #enable = true;
    enable = false;

    # Apple Silicon only: maintain an x86_64 Homebrew installation too.
    #enableRosetta = true;
    enableRosetta = false;

    user = "marcus";

    # Keep while adopting nix-homebrew; disable after migration is complete.
    #autoMigrate = true;
    autoMigrate = false;
  };
}
