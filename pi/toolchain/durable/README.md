# Local Pi Durable launcher

## Set up the optional worker (Linux)

Follow the [Pi npm installation](../../README.md) first. The systemd worker setup needs Linux and `flock`. The user service runs with a clean environment and uses the system Node.js (22.19 or newer), not a shell-specific version manager.

If migrating, close Durable CLI sessions and stop the existing worker before replacing its unit. From the dotfiles root:

```sh
install -Dm644 pi/toolchain/durable/pi-durable-worker.service \
  "${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/pi-durable-worker.service"
systemctl --user daemon-reload
systemctl --user enable --now pi-durable-worker.service
```

The service uses the same `npm-bin` symlink as the shell. The new executables reuse the existing queue and session files under `~/.pi/agent/durable/`; don't delete that directory when retiring the old launcher. The worker is not needed for named CLI sessions.

## Named CLI sessions

`pi-durable` is a print-mode companion to stock `pi`. Named sessions need Node.js 22.19 or newer and `flock` (on macOS, `brew install flock`). Both programs are installed by the same locked npm workspace. It shares the default provider/model and credentials from Pi via its SDK, but does not use or change stock Pi session files. A named session retains the model and working directory it was created with.

```sh
pi-durable my-session 'Explain the layout of this project.'
pi-durable my-session --resume
pi-durable my-session --resume 8  # use the submission ID printed on stderr
```

Run from the same directory each time. `--resume` without an ID waits for the pending input; an explicit ID can also retrieve an already settled answer. A fresh prompt adds a new turn and is rejected if the old input is still pending. Exit code 75 means another process holds that session's lock. Resume requires relaunching the command; there is no background daemon.

Sessions are private SQLite files in `~/.pi/agent/durable/sessions/`. They may contain prompts, source code, and tool results. The only tool is `read`; it runs with your filesystem permissions (not in a sandbox), so use this only for trusted tasks. This launcher does not load stock Pi project instructions, extensions, skills, or MCP servers. The stock `pi` command remains the right choice when you need those features.

Run offline tests with `npm test --prefix pi/toolchain` from the dotfiles root. They check restart recovery, cancellation before execution, and confinement of snapshot reads. They do not test replay of arbitrary tools or side effects.

## Background jobs from interactive Pi

The `pi-durable-worker.service` user unit runs up to two jobs in parallel and restarts after failure. Once npm and Stow are set up and the worker is running, run `/reload` in Pi or open a fresh session:

```text
/delegate text Summarize the tradeoffs of SQLite WAL in three bullets.
/jobs
/jobs JOB_ID
/jobs cancel JOB_ID
```

A successful `/jobs JOB_ID` imports the result into the current conversation, without starting a turn. In the builder's session, follow up with a prompt to reconcile findings against the current candidate. A result can be imported from another Pi session as well. The queue stays on this machine under `~/.pi/agent/durable/jobs/`; it retains briefs, snapshots, transcripts and results without automatic expiry. Don't submit secrets. The service runs while the user systemd manager runs; it is not a remote worker and does not enable lingering.

### Independent charm review

Prepare a small, curated text-only directory (not the whole checkout) with:

- `changes.patch`, the exact review diff including new files;
- the corresponding source under repo-relative paths and relevant `AGENTS.md` files;
- any acceptance criteria or supporting evidence the reviewer needs. Include the baseline revision in the brief, or say it is a new repository.

Then use `/delegate review /path/to/snapshot -- <scope, baseline, acceptance checks>`. Review submission requires confirmation. It copies bounded text into a private bundle, rejects symlinks and common credential filenames, and reports a SHA-256 snapshot ID. This is not a secret scanner: check the whole bundle before submitting. It includes the local reviewer role plus Markdown from `dwellir` and `dwellir-charm-development`. The model can read only exact paths in the copied bundle; no shell, edits, MCP, or Dwellir environment. Missing context is unverified, not a pass. If the builder changes the candidate, submit a new snapshot for any findings that need rechecking.

### Parallel investigation pilot (evidence only)

`pi-investigate` still collects live evidence. Its `launch.sh --helpers` mode automatically queues evidence analysis for eligible cases after the live child exits, so no slash command is required. The durable worker does not source the investigation environment or connect to live systems. For a manual submission, prepare redacted text files in `rpc/` (RPC observations), `signals/` (traffic, errors, or infra observations), and optionally `shared/` (common timeline or routing context). Include source attribution, query windows and time zones; remove tokens, credentials, and sensitive customer data before submission.

```text
/delegate investigate /path/to/evidence -- TARGET | 2026-12-02T10:00:00Z | 2026-12-02T10:30:00Z | What explains the discrepancy?
/jobs case CASE_ID
```

This submits two independent jobs with one case ID and evidence hash. Each gets the investigation skill and relevant references, its own evidence lane and any shared files. The only tool reads bundled text; there is no shell, live endpoint probing, MCP, or production access. `/jobs case CASE_ID` shows status while jobs run, then imports both reports (including any failed/cancelled lane) into the current Pi chat. Ask the coordinator to reconcile them. Cancel individual lanes with `/jobs cancel JOB_ID`.

The tester and credentialed investigator are not wired into the queue.
