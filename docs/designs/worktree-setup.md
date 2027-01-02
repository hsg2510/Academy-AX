# 새 worktree 준비 설계

[WORKTREE-SETUP](../specs/worktree-setup.md) · 변경 설계. Paseo가 부르는 준비 명령만 바뀐다. 구현 진입 판정 — **진입 가능**

| 조건                 | 호출과 책임                                                  | 검증                               |
| -------------------- | ------------------------------------------------------------ | ---------------------------------- |
| WORKTREE-SETUP-01    | Paseo → `paseo.json`의 `worktree.setup`                      | 파일 내용을 비교하는 단위 테스트   |
| WORKTREE-SETUP-02–08 | Paseo나 개발자 → `bash scripts/setup-worktree.sh`, 인자 없음 | 도구 대역으로 실행하는 단위 테스트 |

- 입력 — `PATH`, `HOME`, `NVM_DIR`, `PNPM_HOME`, `XDG_DATA_HOME`, `HOMEBREW_PREFIX`, `TMPDIR`를 읽는다. 표준 입력은 읽지 않는다.
- 결과 — 성공하면 0, 도구가 없으면 1, 단계가 실패하면 그 명령의 종료 코드다. 실패 이유는 stderr에 적는다.
- 상태 — 바꾼 환경 변수는 이 실행에만 적용된다. 실패하면 앞 단계의 결과는 남고, 원인을 고친 뒤 다시 실행하면 된다.

## 결정과 이유

- **`.nvmrc` 버전을 PATH보다 먼저 쓴다.** 이전 명령의 `nvm use`와 같은 Node.js를 유지한다. 그 버전이 없을 때만 `engines.node`를 만족하는 다른 버전을 찾는다.
- **`nvm.sh`를 불러오지 않는다.** nvm의 `versions/node/v<버전>/bin`을 직접 찾아 비대화형 쉘의 설정에 기대지 않는다. `.nvmrc`에는 `lts/*` 같은 별칭이 아니라 숫자 버전을 적어야 한다.
- **PATH 밖의 pnpm은 임시 폴더의 실행 파일로 연결한다.** 패키지 스크립트가 안에서 `pnpm`을 다시 불러도 같은 pnpm을 쓴다. `corepack enable`은 Node.js 설치 폴더를 바꾸므로 쓰지 않는다.
- **Chromium은 `pnpm setup:ade`에 맡긴다.** ADE가 이 프로젝트의 Playwright로 설치하고 다른 worktree가 쓰는 브라우저를 지우지 않는다.
- **GoF 패턴은 적용하지 않는다.** 후보 폴더를 차례로 확인하는 일뿐이라 객체로 나눌 경계가 없다.

## 영향 범위

- 화면과 제품 코드는 바뀌지 않으므로 E2E와 브라우저 QA 지원 코드는 고치지 않는다.
- 새 테스트는 기존 타입 검사, 린트와 Vitest 수집 범위에 들어간다. 쉘 스크립트를 검사하는 도구는 저장소에 없다.
- 팀 격리 사본(`/work/repo`)에는 스크립트와 `paseo.json`을 전달하지 않으므로 이 테스트를 건너뛴다.
- 도구 대역은 실제 설치, 빌드, 네트워크를 확인하지 않는다. macOS와 Ubuntu에서 스크립트를 한 번씩 실행해 확인한다.
