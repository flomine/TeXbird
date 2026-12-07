#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# TeXbird — Copyright (C) 2026 Franck (flomine)
#
# Contrôles de « make release ».
#
#   tools/check-release.sh version        # manifest, README, commit et tag
#   tools/check-release.sh package X.xpi  # le paquet ne contient que le commit
set -euo pipefail
cd "$(dirname "$0")/.."

errors=0
fail() {
  echo "ERROR: $*" >&2
  errors=$((errors + 1))
}

version="$(sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' manifest.json)"

check_version() {
  [[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "manifest.json: invalid version '$version'"
  local short="${version%.*}"
  local tag="v$version"

  [ -z "$(git status --porcelain --untracked-files=no)" ] || fail "uncommitted changes"

  local current
  current="$(sed -n 's/^### \([0-9.]*\).*(current)$/\1/p' README.md)"
  [ "$current" = "$short" ] || fail "README.md: roadmap marks '${current//$'\n'/, }' as current, expected $short"
  grep -qxF "## Known limitations (v$short)" README.md \
    || fail "README.md: no 'Known limitations (v$short)' heading"

  local subject
  subject="$(git log -1 --format=%s)"
  [[ "$subject" == "chore(release): $version"* ]] \
    || fail "last commit is '$subject', expected 'chore(release): $version…'"

  if git rev-parse -q --verify "refs/tags/$tag" >/dev/null \
      && [ "$(git rev-parse "$tag^{commit}")" != "$(git rev-parse HEAD)" ]; then
    fail "$tag already exists on another commit"
  fi
}

check_package() {
  local xpi="$1" file files
  files="$(unzip -Z1 "$xpi")"
  while IFS= read -r file; do
    [[ "$file" == */ ]] && continue
    if ! git cat-file -e "HEAD:$file" 2>/dev/null; then
      fail "$xpi: $file is not committed"
    elif ! unzip -p "$xpi" "$file" | cmp -s - <(git show "HEAD:$file"); then
      fail "$xpi: $file differs from the commit"
    fi
  done <<<"$files"
}

case "${1:-}" in
  version) check_version ;;
  package) check_package "${2:?missing .xpi}" ;;
  *) echo "usage: $0 version | package FILE.xpi" >&2; exit 2 ;;
esac

[ "$errors" -eq 0 ] || exit 1
if [ "$1" = package ]; then
  echo "Release $version ready: $2"
  sha256sum "$2" 2>/dev/null || shasum -a 256 "$2"
fi
