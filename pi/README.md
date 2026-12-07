# Pi configuration

## Install Pi with npm

From the dotfiles root, with Node.js 22.19 or newer, npm, and GNU Stow:

```sh
npm ci --include=dev --prefix pi/toolchain
stow --no-folding --dir="$PWD" --target="$HOME" pi
if [ ! -e "$HOME/.pi/agent/settings.json" ]; then
  cp pi/.pi/agent/settings.json "$HOME/.pi/agent/settings.json"
fi
ln -s "$(pwd -P)/pi/toolchain/node_modules/.bin" "$HOME/.pi/agent/npm-bin"
export PATH="$HOME/.pi/agent/npm-bin:$PATH"
command -v pi
pi --version
```

Create the `npm-bin` symlink once; if the checkout moves, point it at the new location. Put the `PATH` line in your shell startup file, **ahead of** any previous Pi launcher. Start a fresh Pi session and use `/login` if needed. If Stow reports conflicts from existing files, back them up and merge any changes first. Stow links config, skills, themes, and extensions only; the executables come from the locked npm workspace. `~/.pi` and `~/.pi/agent` must be real directories, not symlinks into the checkout. If you have an older folded Stow layout, move local Pi state out of the checkout before replacing the symlink and restowing. Pi writes settings, credentials, caches, and sessions locally; the checked-in settings file is only a template.

The workspace also supplies `pi-durable`, `pi-durable-jobs`, and `pi-durable-worker` without any global npm install. Named sessions work on Linux and macOS with `flock`; the optional systemd worker setup is Linux-only. See [Durable usage and worker setup](toolchain/durable/README.md). The charm workflow uses `/skill:pi-charm-workflow` and still needs its own delegation runner.

## Update the toolchain manually

Use the repository's `pi/toolchain/package-lock.json` as the source of truth. To install a newer lockfile from the repo, close Pi and any Durable CLI sessions, stop the Durable worker if it is running, rerun `npm ci --include=dev --prefix pi/toolchain`, and restart the worker if needed. To prepare a new lockfile, update the exact Pi and SDK pins in both workspace manifests, run `npm install --package-lock-only --prefix pi/toolchain`, then install and run `npm test --prefix pi/toolchain` before committing. Do not use `pi update --all` on this setup; update separately managed Pi extension packages with `pi update --extensions` when needed. Automatic toolchain upgrades are deferred.

## Git workflow

The global instructions route Git work through `git-workflow`, which loads `better-commits` for commit review and drafting. If either skill already exists as a regular file on another machine, back it up and merge any local changes before Stowing this package.

## Dwellir investigations

Pi routes Dwellir investigations to a separate child process. You can also start one explicitly with `/skill:pi-investigate <question>`. The launcher sources `/home/marcus/.config/dwellir/.envrc` on every run and loads the installed `dwellir-investigation` skill. Updates to `.envrc` take effect on the next investigation without a Pi reload. Keep the file local and treat it as trusted Bash code. Its environment is confined to the investigation process and its descendants. When the separate local durable worker is installed, the skill uses `launch.sh --helpers TARGET START_UTC END_UTC BRIEF` for eligible non-sensitive cases. The live child runs once. Only two bounded, derived summaries may enter the credential-free queue; the coordinator returns the live report and both helper results (or a pending case ID). Quick, sensitive, and customer-specific cases use the original launcher.

## Charm workflow profile

Edit [`charm-workflow/profile.md`](.pi/agent/charm-workflow/profile.md) to select additional engineering skills per repository. Name the repositories it applies to and the installed skills each role must load. Do not add private repository details or credentials to the shared profile.
