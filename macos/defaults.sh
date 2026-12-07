#!/bin/bash
# macOS preferences migrated from dots/nix/modules/macos.nix.
set -euo pipefail
[[ $(uname -s) == Darwin ]] || { echo 'macOS only' >&2; exit 1; }
[[ $EUID != 0 ]] || { echo 'Run as your regular user, not sudo.' >&2; exit 1; }
# Optional: --dock-layout replaces all pinned Dock items.
case "${1:-}" in '') reset_dock=0;; --dock-layout) reset_dock=1;; *) echo 'Usage: defaults.sh [--dock-layout]' >&2; exit 2;; esac
apps=( '/Applications/Firefox.app' '/Applications/Brave Browser.app' '/System/Applications/Messages.app' '/System/Applications/FaceTime.app' '/System/Applications/Mail.app' '/System/Applications/Calendar.app' '/System/Applications/Notes.app' '/System/Applications/System Settings.app' )
if (( reset_dock )); then
  command -v dockutil >/dev/null || { echo 'Install dockutil first: brew install dockutil' >&2; exit 1; }
  for app in "${apps[@]}" "$HOME/Downloads"; do
    [[ -d "$app" ]] || { echo "Missing: $app; Dock unchanged." >&2; exit 1; }
  done
fi
sudo -v
backup="$HOME/.local/state/macos-defaults/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$backup"
for domain in NSGlobalDomain com.apple.dock com.apple.finder com.apple.screencapture com.apple.AppleMultitouchTrackpad com.apple.driver.AppleBluetoothMultitouch.trackpad; do
  /usr/bin/defaults export "$domain" "$backup/$domain.plist" 2>/dev/null || true
done
sudo /usr/bin/defaults export \
    /Library/Preferences/com.apple.loginwindow \
    "$backup/loginwindow.plist" 2>/dev/null || true

# Dock
defaults write com.apple.dock autohide -bool true
defaults write com.apple.dock autohide-delay -float 0.05
defaults write com.apple.dock orientation -string left
defaults write com.apple.dock showDesktopGestureEnabled -bool true
defaults write com.apple.dock showMissionControlGestureEnabled -bool true

# Finder
defaults write com.apple.finder FXDefaultSearchScope -string SCcf
defaults write com.apple.finder FXPreferredViewStyle -string icnv
defaults write com.apple.finder ShowStatusBar -bool true
defaults write com.apple.finder ShowExternalHardDrivesOnDesktop -bool true
defaults write com.apple.finder ShowHardDrivesOnDesktop -bool false
defaults write com.apple.finder ShowRemovableMediaOnDesktop -bool true
defaults write com.apple.finder _FXSortFoldersFirst -bool true
defaults write com.apple.finder ShowRecentTags -bool false

# Screenshots and login window
defaults write com.apple.screencapture type -string png
sudo /usr/bin/defaults write /Library/Preferences/com.apple.loginwindow GuestEnabled -bool false

# Global preferences
defaults write NSGlobalDomain AppleICUForce24HourTime -bool true
defaults write NSGlobalDomain AppleMeasurementUnits -string Centimeters
defaults write NSGlobalDomain AppleMetricUnits -int 1
defaults write NSGlobalDomain AppleTemperatureUnit -string Celsius
defaults write NSGlobalDomain AppleShowAllExtensions -bool true
defaults write NSGlobalDomain AppleInterfaceStyle -string Dark
defaults write NSGlobalDomain AppleInterfaceStyleSwitchesAutomatically -bool true
defaults write NSGlobalDomain KeyRepeat -int 2
defaults write NSGlobalDomain NSTableViewDefaultSizeMode -int 2
defaults write NSGlobalDomain NSAutomaticCapitalizationEnabled -bool false
defaults write NSGlobalDomain NSAutomaticDashSubstitutionEnabled -bool true
defaults write NSGlobalDomain NSAutomaticPeriodSubstitutionEnabled -bool false
defaults write NSGlobalDomain NSAutomaticQuoteSubstitutionEnabled -bool true
defaults write NSGlobalDomain NSAutomaticSpellingCorrectionEnabled -bool false
defaults write NSGlobalDomain _HIHideMenuBar -bool false
defaults write NSGlobalDomain com.apple.springing.enabled -bool true
defaults write NSGlobalDomain com.apple.springing.delay -float 0.5
defaults write NSGlobalDomain com.apple.trackpad.forceClick -bool true
defaults write NSGlobalDomain com.apple.trackpad.scaling -float 1.0

# Internal and Bluetooth trackpads
for domain in com.apple.AppleMultitouchTrackpad com.apple.driver.AppleBluetoothMultitouch.trackpad; do
  defaults write "$domain" Clicking -bool true
  defaults write "$domain" TrackpadRightClick -bool true
  defaults write "$domain" TrackpadThreeFingerDrag -bool true
  defaults write "$domain" TrackpadThreeFingerHorizSwipeGesture -int 0
  defaults write "$domain" TrackpadThreeFingerTapGesture -int 0
  defaults write "$domain" TrackpadThreeFingerVertSwipeGesture -int 0
  defaults write "$domain" TrackpadFourFingerHorizSwipeGesture -int 2
  defaults write "$domain" TrackpadFourFingerVertSwipeGesture -int 2
  defaults write "$domain" TrackpadFourFingerPinchGesture -int 2
  defaults write "$domain" TrackpadPinch -bool true
  defaults write "$domain" TrackpadRotate -bool true
  defaults write "$domain" TrackpadTwoFingerDoubleTapGesture -bool true
  defaults write "$domain" TrackpadTwoFingerFromRightEdgeSwipeGesture -int 3
  defaults write "$domain" Dragging -bool false
  defaults write "$domain" DragLock -bool false
  defaults write "$domain" TrackpadCornerSecondaryClick -int 0
  defaults write "$domain" FirstClickThreshold -int 1
  defaults write "$domain" SecondClickThreshold -int 1
  defaults write "$domain" ActuationStrength -int 1
  defaults write "$domain" ActuateDetents -bool false
  defaults write "$domain" TrackpadMomentumScroll -bool true
done

if (( reset_dock )); then
  dockutil --remove all --no-restart
  for app in "${apps[@]}"; do
    dockutil --add "$app" --no-restart
  done
  dockutil --add "$HOME/Downloads" --sort dateadded --display stack --view fan --no-restart
fi

killall Dock 2>/dev/null || true
killall Finder 2>/dev/null || true
killall SystemUIServer 2>/dev/null || true

printf 'Preferences applied. Backups: %s\nLog out and back in if some settings do not take effect.\n' "$backup"
