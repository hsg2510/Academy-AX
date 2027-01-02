#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
# 프로젝트 실행기가 사내 npm 고정 버전과 의존성을 검증한다.
node .ade/ade.mjs --version
exec node .ade/ade.mjs project browser
