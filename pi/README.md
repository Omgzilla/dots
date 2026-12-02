# Pi configuration

From the dotfiles checkout, install the personal Pi workflows with:

```sh
mkdir -p "$HOME/.pi/agent/skills" "$HOME/.pi/agent/extensions" "$HOME/.agents/skills"
stow --dir="$PWD" --target="$HOME" pi
```

On a fresh machine, the `mkdir` step keeps the agent's skills and extensions directories and the shared skills directory as real directories.

This links `settings.json`, packaged skills and extensions, `themes/`, `charm-workflow/`, and `AGENTS.md` from `pi/.pi/agent/` into `~/.pi/agent/`. If Stow reports conflicts from existing local files, back them up and merge any changes before rerunning Stow. It also links the two Git skills into `~/.agents/skills/` without managing other skills there. It does not install Pi. Keep credentials and session history outside this repository. Start Pi (or run `/reload`). The charm workflow uses `/skill:pi-charm-workflow` and still needs its own delegation runner.

## Upgrading Pi

Run `/upgrade` and confirm. It uses `pi update --all` for the CLI and managed extension packages (global and, if trusted, the current project). It doesn't advance pinned package sources or rewrite local extension files. Restart Pi with `pi -c` to continue the session on the updated version.

On the local Linux Durable setup, `/upgrade` also pins the Durable SDK dependencies to the installed Pi release. It installs and tests the new dependencies in a staging directory before replacing the old ones, restarting `pi-durable-worker.service` only if it was running. If staging fails, Durable stays on the old version even if Pi has already updated. Close `pi-durable` CLI sessions before upgrading. The Durable launcher is installed separately from these dotfiles; make sure it also holds a shared lock for the life of each CLI session. In the shell launcher, after it sets `app` to the Durable app directory and runs `umask 077`, add this before the final `exec`:

```sh
exec 9>>"$app/upgrade.lock"
if ! flock --shared --nonblock 9; then
  printf '%s\n' 'Pi Durable is being upgraded; retry after /upgrade finishes.' >&2
  exit 75
fi
```

## Git workflow

The global instructions route Git work through `git-workflow`, which loads `better-commits` for commit review and drafting. If either skill already exists as a regular file on another machine, back it up and merge any local changes before Stowing this package.

## Dwellir investigations

Pi routes Dwellir investigations to a separate child process. You can also start one explicitly with `/skill:pi-investigate <question>`. The launcher sources `/home/marcus/.config/dwellir/.envrc` on every run and loads the installed `dwellir-investigation` skill. Updates to `.envrc` take effect on the next investigation without a Pi reload. Keep the file local and treat it as trusted Bash code. Its environment is confined to the investigation process and its descendants. When the separate local durable worker is installed, the skill uses `launch.sh --helpers TARGET START_UTC END_UTC BRIEF` for eligible non-sensitive cases. The live child runs once. Only two bounded, derived summaries may enter the credential-free queue; the coordinator returns the live report and both helper results (or a pending case ID). Quick, sensitive, and customer-specific cases use the original launcher.

## Charm workflow profile

Edit [`charm-workflow/profile.md`](.pi/agent/charm-workflow/profile.md) to select additional engineering skills per repository. Name the repositories it applies to and the installed skills each role must load. Do not add private repository details or credentials to the shared profile.
