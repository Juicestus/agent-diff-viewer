#!/bin/bash
# Tags the pushed commit and waits for GitHub to publish the release
set -euo pipefail
cd "$(dirname "$0")/.."

fail() {
    echo "$1" >&2
    exit 1
}

# Waits for the test and build run of a branch or tag
watch_run() {
    local ref=$1 id=""
    for _ in {1..20}; do
        id=$(gh run list --workflow build.yml --branch "$ref" --commit "$commit" --limit 1 --json databaseId --jq '.[].databaseId')
        if [ -n "$id" ]; then break; fi
        sleep 3
    done
    if [ -z "$id" ]; then fail "GitHub hasn't started a run for $ref"; fi
    gh run watch "$id" --exit-status || fail "The run for $ref failed. See it with: gh run view $id --log-failed"
}

tag="v$(node -p "require('./package.json').version")"
commit=$(git rev-parse HEAD)

git fetch --quiet --tags origin
[ "$(git branch --show-current)" = master ] || fail "Switch to master first"
[ -z "$(git status --porcelain)" ] || fail "Commit your changes first"
[ "$commit" = "$(git rev-parse origin/master)" ] || fail "Push or pull first, since master doesn't match GitHub"
[ -z "$(git tag --list "$tag")" ] || fail "$tag already exists. Change the version in package.json first"

echo "Waiting for the tests on master"
watch_run master

read -r -p "Publish $tag from \"$(git log -1 --format=%s)\"? [y/N] " answer
[ "$answer" = y ] || fail "Nothing was published"

git tag "$tag"
git push --quiet origin "$tag"

echo "Building and publishing $tag"
watch_run "$tag"
gh release view "$tag" --json url --jq .url
