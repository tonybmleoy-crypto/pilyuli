#!/bin/sh
# Publishes the committed state of site/ to GitHub Pages with a unique cache version.
set -e
cd "$(dirname "$0")"
[ -z "$(git status --porcelain)" ] || { echo "Сначала закоммитьте изменения"; exit 1; }
git push origin main
tmp=$(mktemp -d); rev=$(git rev-parse --short HEAD)
git fetch -q origin gh-pages
git worktree add -q --detach "$tmp/pages" origin/gh-pages
trap 'git worktree remove --force "$tmp/pages"' EXIT
git -C "$tmp/pages" rm -rq .
git archive HEAD:site | tar -x -C "$tmp/pages"
sed -i.bak "s/pilyuli-dev/pilyuli-$rev/" "$tmp/pages/sw.js" && rm "$tmp/pages/sw.js.bak"
git -C "$tmp/pages" add -A
git -C "$tmp/pages" commit -qm "Release $rev"
git -C "$tmp/pages" push -q origin HEAD:gh-pages
echo "Released $rev"
