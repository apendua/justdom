#!/usr/bin/env bash
# Fails when a commit in <base>..<head> adds a file that .gitattributes keeps
# in Git LFS but that was committed whole, or when <head> still holds one.
# `git lfs fsck --pointers` on a range reads each commit's own .gitattributes,
# and so misses a file from before its rule. This holds every file the range
# adds against the rules in the checkout.
#
#   common/scripts/check-lfs.sh <base> <head>
set -euo pipefail

base="$1"
head="$2"
failed=0

# In a variable, so that a range Git cannot read stops the script here.
added="$(
  git rev-list --objects "$base..$head" |
    git cat-file --batch-check='%(objecttype) %(objectname) %(rest)'
)"

while read -r type object path; do
  [ "$type" = blob ] || continue
  [ "$(git -c core.quotePath=false check-attr filter -- "$path")" = "$path: filter: lfs" ] || continue
  git cat-file blob "$object" | git lfs pointer --check --stdin > /dev/null 2>&1 && continue
  echo "$path was committed whole (blob $object), not as a Git LFS pointer."
  failed=1
done <<< "$added"

git lfs fsck --pointers "$head" || failed=1

if [ "$failed" = 1 ]; then
  echo "CONTRIBUTING.md, under \"Large files\", says how to mend it."
fi
exit "$failed"
