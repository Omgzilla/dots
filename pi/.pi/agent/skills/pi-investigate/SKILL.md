---
name: pi-investigate
description: Start a Dwellir investigation in a separate Pi agent with the local investigation environment loaded. Use for Dwellir endpoint behavior, customer incidents, analytics, or infrastructure investigations.
compatibility: Pi with Bash and the installed dwellir-investigation skill.
---

# Delegate a Dwellir investigation

Get the target, question, and time window if needed. Run the launcher from the relevant working directory; do not run the live investigation in the parent session.

## Use the durable helpers when they add value

For a substantial, non-sensitive investigation with a bounded UTC window and a genuine RPC question plus an independent traffic/error/infrastructure question, use the helpers mode by default:

```bash
bash "$HOME/.pi/agent/skills/pi-investigate/launch.sh" --helpers \
  'NETWORK-OR-SERVICE-LABEL' 'START_UTC' 'END_UTC' 'Investigation brief and approved scope'
```

Use timestamps like `2026-12-02T10:00:00Z`, and a non-sensitive target label, not a URL or customer identifier. The launcher runs the credentialed investigator once. If it can produce two safe aggregate summaries, the launcher automatically queues two durable evidence-analysis jobs and returns their case ID and reports. No slash command or second live investigation is needed. The helpers do not get credentials or raw live access. Allow at least nine minutes for the wrapper's collection and helper wait unless a task-specific limit is required.

Reconcile the reports with the live investigator's evidence. Helpers only analyze summaries; their agreement is not a second live verification. Preserve gaps or disagreement. If jobs are still pending, check the case using `"$HOME/.pi/agent/npm-bin/pi-durable-jobs" case CASE_ID` (or `/jobs case CASE_ID` in interactive Pi) when useful; otherwise report the live findings with the pending ID. If the launcher says the summaries were missing or unsafe, use the live result and explain why helpers were skipped. Do not retry the same live collection just to populate helper summaries.

## Use the standard launcher otherwise

For quick, single-source, open-ended, sensitive, or customer-specific cases, and when durable helpers are unavailable, use:

```bash
bash "$HOME/.pi/agent/skills/pi-investigate/launch.sh" 'Describe the target, time window, scope, and question here.'
```

Pass arguments as shell-quoted data, not executable text. Include relevant context but no secrets. Only the live child sources the local Dwellir environment. Report its evidence, conclusions, and gaps. If live startup fails, report the blocker and do not fall back to an unsourced session.
