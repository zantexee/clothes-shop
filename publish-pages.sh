#!/bin/sh
# Copies public/ to the gh-pages branch, switched to on-device storage.
set -e
root=$(git rev-parse --show-toplevel)
dir=$(mktemp -d)
trap 'git -C "$root" worktree remove --force "$dir/site"' EXIT
cd "$root"
if git fetch origin gh-pages 2>/dev/null; then
  git worktree add --detach "$dir/site" FETCH_HEAD
else
  git worktree add --detach "$dir/site"
  git -C "$dir/site" checkout --orphan pages-build
fi
cd "$dir/site"
git rm -rfq . 2>/dev/null || true
cp -R "$root/public/." .
touch .nojekyll
sed 's#<meta name="theme-color"#<meta name="robots" content="noindex"><meta name="shop-storage" content="device">&#' "$root/public/index.html" > index.html
git add -A
if git diff --cached --quiet; then echo "Nothing new to publish."; exit 0; fi
git commit -qm "${1:-Update the trial shop}"
git push origin HEAD:refs/heads/gh-pages
