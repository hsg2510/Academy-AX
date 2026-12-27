#!/bin/sh
set -eu

revision=5ba1cdf1a7a6111094401dbb98a299d9e99e9c2d
directory=.ade/tools/source
remote=https://github.com/hsg2510/Auto-Develop-Everything.git

build_ade() (
    cd "$1"
    pnpm install --frozen-lockfile
    pnpm build
    pnpm exec playwright install chromium
    test "$(node apps/cli/dist/index.js --version)" = 0.5.0
)

if [ -d "$directory/.git" ] && [ "$(git -C "$directory" rev-parse HEAD)" = "$revision" ]; then
    if [ -n "$(git -C "$directory" status --porcelain)" ]; then
        echo "ADE 설치본에 변경이 있습니다. $directory 경로를 확인하세요." >&2
        exit 1
    fi
    build_ade "$directory"
    exit 0
fi

mkdir -p .ade/tools
stage=$(mktemp -d .ade/tools/install.XXXXXXXX)
trap 'rm -rf "$stage"' EXIT
git clone --revision="$revision" --depth 1 "$remote" "$stage/source"
test "$(git -C "$stage/source" rev-parse HEAD)" = "$revision"
build_ade "$stage/source"
if [ -e "$directory" ]; then
    backup=$(mktemp -d .ade/tools/previous.XXXXXXXX)
    mv "$directory" "$backup/source"
    echo "기존 ADE 설치본 보관 위치: $backup/source"
fi
if ! mv "$stage/source" "$directory"; then
    if [ -n "${backup:-}" ]; then mv "$backup/source" "$directory"; fi
    exit 1
fi
