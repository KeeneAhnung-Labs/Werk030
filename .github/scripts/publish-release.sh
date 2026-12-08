#!/usr/bin/env bash
# Publish a GitHub release for a tag that is already pushed. It refuses unless the remote tag, the
# checkout and the VERSION file all agree, so a moved or missing tag is never published, and unless the
# commit is on main, so a tag on the wrong branch does not ship by mistake. Who may push tags is the
# repository's own rule: this script comes from the tagged commit.
# Usage: publish-release.sh vX.Y.Z <full 40-character commit sha> [asset file...]
#        (from the repo root, on that commit)
set -euo pipefail

die() { echo "publish-release: $1" >&2; exit 1; }

[ "$#" -ge 2 ] || die "usage: publish-release.sh <tag> <sha> [asset file...]"
tag=$1 sha=$2
shift 2
for asset in "$@"; do [ -f "$asset" ] || die "asset not found: $asset"; done
[[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "tag must look like v1.2.3"
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || die "target must be a full 40-character commit sha"
[ -f VERSION ] || die "VERSION file not found in $(pwd)"
[ "v$(tr -d '[:space:]' < VERSION)" = "$tag" ] || die "tag $tag does not match VERSION"
[ "$(git rev-parse HEAD)" = "$sha" ] || die "checkout is not at $sha"

# An annotated tag lists its own object and, on the ^{} line, the commit it points at.
remote=$(git ls-remote origin "refs/tags/$tag" "refs/tags/$tag^{}") || die "cannot read remote tag $tag"
peeled=$(printf '%s\n' "$remote" | awk -v r="refs/tags/$tag^{}" '$2 == r { print $1 }')
plain=$(printf '%s\n' "$remote" | awk -v r="refs/tags/$tag" '$2 == r { print $1 }')
resolved=${peeled:-$plain}
[ -n "$resolved" ] || die "remote tag $tag not found"
[ "$resolved" = "$sha" ] || die "remote tag $tag points at $resolved, not $sha"
git merge-base --is-ancestor "$sha" origin/main || die "commit $sha is not on main"

# exec: gh's exit code is ours, so a failed release is never reported as success.
exec gh release create "$tag" --verify-tag --target "$sha" --title "factory-board $tag" --generate-notes "$@"
