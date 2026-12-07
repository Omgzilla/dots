STOW := stow --dir="$(CURDIR)" --target="$(HOME)"
BREWFILE := $(CURDIR)/homebrew/Brewfile
NIX_DEVSHELLS := $(CURDIR)/nix/devshells

.PHONY: home work mac delete-home delete-work delete-mac help
.PHONY: brew-sync brew-update brew-save brew-check brew-cleanup
.PHONY: nix-update nix-check nix-clean nix-shells
.PHONY: mac-setup mac-update mac-clean
.PHONY: macos-defaults macos-dock

.DEFAULT_GOAL := help

help:
	@echo "Dotfiles management:"
	@echo "  make home            Linux home"
	@echo "  make work            Linux work"
	@echo "  make mac             macOS dotfiles"
	@echo "  make mac-setup       Configure macOS"
	@echo "  make mac-update      Update packages"
	@echo "  make mac-clean       Clean package stores"
	@echo "  make macos-defaults  Apply preferences"
	@echo "  make macos-dock      Restore Dock layout"
	@echo "  make brew-save       Export Brewfile"
	@echo "  make nix-shells      List devshells"

home:
	$(STOW) bash bin brave chromium dms fontconfig fonts foot gtk-home mango mango-home mimeapps-home nvim rofi shell-home solaar tmux waybar waypaper-home zed
	$(STOW) --no-folding pi

work:
	$(STOW) bash bin brave chromium dms fontconfig fonts foot gtk-work juju-config mango mango-work mimeapps-work nvim rofi shell-work solaar terminator waybar waypaper-work tmux zed
	$(STOW) --no-folding pi

mac:
	$(STOW) fonts ghostty nvim shell-mac tmux zsh

delete-home:
	$(STOW) -D bash bin brave chromium dms fontconfig fonts foot gtk-home mango mango-home mimeapps-home nvim rofi shell-home solaar tmux waybar waypaper-home zed
	$(STOW) --no-folding -D pi

delete-work:
	$(STOW) -D bash bin brave chromium dms fontconfig fonts foot gtk-work juju-config mango mango-work mimeapps-work nvim rofi shell-work solaar terminator waybar waypaper-work tmux zed
	$(STOW) --no-folding -D pi

delete-mac:
	$(STOW) -D fonts ghostty nvim shell-mac tmux zsh

brew-sync:
	brew bundle install --file="$(BREWFILE)" --no-upgrade

brew-update:
	brew update
	brew upgrade

brew-save:
	brew bundle dump --file="$(BREWFILE)" --force

brew-check:
	brew bundle check --file="$(BREWFILE)"

brew-cleanup:
	brew cleanup

nix-update:
	nix flake update --flake "$(NIX_DEVSHELLS)"

nix-check:
	nix flake check "$(NIX_DEVSHELLS)"

nix-clean:
	nix store gc

nix-shells:
	nix flake show "$(NIX_DEVSHELLS)"

macos-defaults:
	bash "$(CURDIR)/macos/defaults.sh"

macos-dock:
	bash "$(CURDIR)/macos/defaults.sh" --dock-layout

mac-setup:
	$(MAKE) brew-sync
	$(MAKE) mac
	$(MAKE) macos-defaults

mac-update:
	$(MAKE) brew-update
	$(MAKE) nix-update

mac-clean:
	$(MAKE) brew-cleanup
	$(MAKE) nix-clean
