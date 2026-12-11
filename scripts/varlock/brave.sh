#!/bin/sh
set -eu
umask 077

fail() {
  printf '%s\n' "$*" >&2
  exit 1
}

usage="Usage: sh $0 prepare | enter [--answers] | encrypt"
mode=${1:-}
answers=0
case "$mode" in
  enter)
    case "$#:${2:-}" in
      1:) ;;
      2:--answers) answers=1 ;;
      *) fail "$usage" ;;
    esac
    ;;
  prepare|encrypt) [ "$#" -eq 1 ] || fail "$usage" ;;
  *) fail "$usage" ;;
esac
command -v varlock >/dev/null 2>&1 || fail 'Install Varlock first: https://varlock.dev/getting-started/installation/'

config_dir="$HOME/.config/varlock/pi"
[ ! -L "$config_dir" ] || fail "Expected a regular directory: $config_dir"
if [ "$mode" = prepare ]; then
  mkdir -p "$config_dir"
fi
[ -d "$config_dir" ] || fail 'Run prepare first.'
cd "$config_dir"

for file in .env.schema .env.local; do
  if [ -L "$file" ] || { [ -e "$file" ] && [ ! -f "$file" ]; }; then
    fail "Expected a regular file: $config_dir/$file"
  fi
done

schema() {
  printf '%s\n' \
    '# @optional @sensitive' 'BRAVE_SEARCH_API_KEY=' '' \
    '# @optional @sensitive' 'BRAVE_ANSWERS_API_KEY='
}

if [ "$mode" = prepare ]; then
  if [ ! -e .env.schema ]; then
    (set -C; schema > .env.schema)
  fi
fi
[ -f .env.schema ] || fail 'Run prepare first.'
schema | cmp -s - .env.schema || fail "Existing schema differs from this guide: $config_dir/.env.schema"
if [ "$mode" = prepare ]; then
  chmod 700 "$config_dir"
  if [ ! -e .env.local ]; then
    (set -C; : > .env.local)
  fi
fi
[ -f .env.local ] || fail 'Run prepare first.'

case "$mode" in
  prepare)
    chmod 600 .env.local
    printf 'Prepared %s without changing existing file contents.\n' "$config_dir"
    ;;
  enter)
    [ -t 0 ] && [ -t 1 ] || fail 'Run enter in your own interactive terminal.'
    chmod 600 .env.local
    tmp=$(mktemp .env.local.XXXXXXXX)
    backup=
    restore=0
    cleanup() {
      if [ "$restore" -eq 1 ]; then
        mv -f "$backup" .env.local || fail "Could not restore .env.local; original is in $backup"
      fi
      rm -f "$tmp" ${backup:+"$backup"}
    }
    trap cleanup 0
    trap 'exit 1' HUP INT TERM
    awk -v answers="$answers" -v quote="'" '
      function blank(value) {
        sub(/^[[:space:]]+/, "", value)
        sub(/[[:space:]]+$/, "", value)
        return value == "" || value == "\"\"" || value == (quote quote)
      }
      /^[[:space:]]*BRAVE_SEARCH_API_KEY[[:space:]]*=/ {
        search_seen = 1
        if (blank(substr($0, index($0, "=") + 1))) {
          $0 = "BRAVE_SEARCH_API_KEY=varlock(prompt)"
        }
      }
      answers && /^[[:space:]]*BRAVE_ANSWERS_API_KEY[[:space:]]*=/ {
        answers_seen = 1
        if (blank(substr($0, index($0, "=") + 1))) {
          $0 = "BRAVE_ANSWERS_API_KEY=varlock(prompt)"
        }
      }
      { print }
      END {
        if (!search_seen) print "BRAVE_SEARCH_API_KEY=varlock(prompt)"
        if (answers && !answers_seen) print "BRAVE_ANSWERS_API_KEY=varlock(prompt)"
      }
    ' .env.local > "$tmp"
    backup=$(mktemp .env.local.XXXXXXXX)
    cp -p .env.local "$backup"
    restore=1
    if ! cmp -s "$tmp" .env.local; then
      mv -f "$tmp" .env.local
    fi
    unset BRAVE_SEARCH_API_KEY BRAVE_ANSWERS_API_KEY
    varlock load
    chmod 600 .env.local
    restore=0
    ;;
  encrypt)
    [ -s .env.local ] || fail 'Enter a Search key first.'
    unset BRAVE_SEARCH_API_KEY BRAVE_ANSWERS_API_KEY
    chmod 600 .env.local
    varlock encrypt --file .env.local
    chmod 600 .env.local
    varlock load --agent
    ;;
esac
