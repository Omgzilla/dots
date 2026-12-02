#!/usr/bin/env bash
# Run with Bash. Only this child and its subprocesses receive the extra environment.
set -e

investigation_dir=$(dirname -- "$(readlink -f -- "${BASH_SOURCE[0]}")")

# Start the coordinator before sourcing credentials; only the live child needs them.
if [[ ${1-} == --helpers ]]; then
  shift
  exec node "$investigation_dir/helpers.mjs" "$@"
fi

helper_prompt=()
helper_destination=
if [[ ${1-} == --collect-for-helpers && $# == 3 && -d $2 ]]; then
  helper_prompt=(--append-system-prompt "$investigation_dir/helper-collection.md")
  helper_destination=$2
  shift 2
fi

if [[ $# != 1 || -z ${1//[[:space:]]/} ]]; then
  printf 'Usage: bash launch.sh "investigation brief"\n       bash launch.sh --helpers TARGET START_UTC END_UTC "investigation brief"\n' >&2
  exit 2
fi

investigation_task=$1
investigation_cwd=$PWD
investigation_envrc=/home/marcus/.config/dwellir/.envrc
investigation_skill=$HOME/.agents/skills/dwellir-investigation/SKILL.md

required_files=("$investigation_envrc" "$investigation_skill" "$investigation_dir/investigator.md")
if [[ -n ${helper_destination-} ]]; then
  required_files+=("$investigation_dir/helper-collection.md")
  investigation_task+=$'\n\nHelper summary staging directory: '"$helper_destination"
fi
for investigation_file in "${required_files[@]}"; do
  if [[ ! -r $investigation_file ]]; then
    printf 'Investigator cannot read %s\n' "$investigation_file" >&2
    exit 1
  fi
done

# Treat .envrc as trusted Bash; relative paths resolve next to the file.
# Suppress source output because it may contain credentials.
cd -- "${investigation_envrc%/*}"
trap 'printf "Could not load the Dwellir investigation environment.\n" >&2' EXIT
set -a
source "$investigation_envrc" >/dev/null 2>&1
set +a
trap - EXIT
cd -- "$investigation_cwd"

exec pi --print --no-session --no-approve --no-context-files \
  --tools read,bash,grep,find,ls,codemode \
  --skill "$investigation_skill" \
  --append-system-prompt "$investigation_dir/investigator.md" \
  "${helper_prompt[@]}" \
  -- "Investigate: $investigation_task"
