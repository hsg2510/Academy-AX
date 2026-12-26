#!/bin/sh
set -eu

revision=5a5c9d93652242d5194e06d6344f916d80b43e66
directory=.ade/tools/source
if [ ! -d "$directory/.git" ]; then
    git clone --revision="$revision" --depth 1 https://github.com/hsg2510/Auto-Develop-Everything.git "$directory"
fi
cd "$directory"
if [ "$(git rev-parse HEAD)" != "$revision" ]; then
    echo "ADE 버전이 다릅니다. .ade/tools/source를 옮긴 후 다시 실행하세요." >&2
    exit 1
fi
pnpm install --frozen-lockfile
pnpm build
pnpm exec playwright install chromium
