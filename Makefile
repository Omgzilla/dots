STOW := stow --dir=$(CURDIR) --target=$(HOME)

.PHONY: home work mac delete-home delete-work delete-mac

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

# MacOS
# macOS package management
BREWFILE := $(CURDIR)/homebrew/Brewfile
NIX_DEVSHELLS := $(CURDIR)/nix/devshells

.PHONY: brew-sync brew-update brew-save brew-check brew-cleanup
.PHONY: nix-update nix-check nix-clean nix-shells
.PHONY: mac-setup mac-update mac-clean
.PHONY: macos-defaults macos-dock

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
