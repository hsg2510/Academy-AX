# Academy-AX

[개발자 코드 지도](docs/code-map.html) · 미커밋 파일을 포함한 로컬 코드의 기능별 호출 트리와 모듈 의존 관계에서 구현 코드, 상태 변화, 실패 처리와 테스트를 함께 읽을 수 있다. QA 후 `python3 -B scripts/code-map/finish.py`로 [코드 지도 갱신](scripts/code-map/README.md)

[업무 흐름도](docs/project-map.html) · 저장소에서 HTML을 브라우저로 열면 전체 구조와 업무별 처리 단계, 구현 파일, 설계와 명세를 확인할 수 있다.

사내 npm의 ADE 1.2.0과 Next.js를 사용한다. [프로젝트 실행 규칙](.ade/develop.md)에 품질 검사와 전용 코드 지도 절차가 있다.

## 최초 설치

Node.js 24.22.1 이상, pnpm 10.33.0, npm, Git, Python 3을 준비한다. 사내망 또는 VPN에서 저장소 루트로 이동한다.

```sh
pnpm install --frozen-lockfile
pnpm setup:ade
pnpm ade project onboard --check
```

`pnpm ade`는 `.ade/ade.mjs`로 실행한다. 첫 실행에서 사내 npm의 고정 버전을 받아 검증한다. `pnpm setup:ade`는 Chromium도 준비한다. 이전 소스 설치와 QA 보고서는 로컬에 유지한다. 다른 컴퓨터에 전달할 때는 실행기, 고정 설정과 잠금 파일, 팀 규칙 및 검사 원본만 Git에 포함한다.

판을 올릴 때는 `pnpm ade project update --registry-version <버전>` 후 `pnpm ade project onboard --check`로 공통 스킬과 검사 구성을 확인한다. 변경 계획을 대조하고 필요한 경우에만 `pnpm ade project onboard`로 적용한다. 팀이 관리하는 품질 설정을 유지하고 코드 지도 어댑터와 샌드박스도 재검증한다. [지도 연결 코드](scripts/code-map/README.md#ai-해설과-정적-분석)는 ADE의 공개 SDK `askStructured`를 쓰므로 1.2.0보다 낮은 버전으로 되돌리면 새 AI 해설을 요청할 수 없다.

### Paseo worktree 준비

Paseo로 worktree를 만들면 `paseo.json`이 `bash scripts/setup-worktree.sh`를 실행한다. macOS와 Linux에서 똑같이 동작하며 직접 실행해도 된다. 의존성 설치, `build:packages`, `setup:ade`를 차례로 실행하고 하나라도 실패하면 멈춘다. 원인을 고친 뒤 같은 명령을 다시 실행한다.

| 미리 준비할 것        | 찾는 순서                                                                                     |
| --------------------- | --------------------------------------------------------------------------------------------- |
| Node.js 24.22.1 이상  | nvm의 `.nvmrc` 버전 → PATH → nvm에서 주 버전이 같은 가장 높은 버전 → Homebrew(macOS)          |
| pnpm 10 이상          | PATH → `PNPM_HOME` → `~/.local/share/pnpm` 또는 `~/Library/pnpm` → Homebrew(macOS) → Corepack |
| 사내망 또는 VPN       | 고정한 ADE를 처음 받을 때 필요하다                                                            |
| Chromium의 라이브러리 | Linux에서만 필요하다. 스크립트가 확인하지 않으므로 아래 명령으로 컴퓨터마다 한 번 설치한다    |

```sh
pnpm exec playwright install-deps chromium   # Linux. 관리자 권한을 요청할 수 있다
```

스크립트는 Node.js, pnpm, 시스템 패키지를 설치하지 않고 쉘 프로필도 바꾸지 않는다. 필요한 도구가 없으면 설치할 버전을 알려 준다.

## AI 공급자

`ADE_AI_PROVIDER`에 `claude` 또는 `codex`를 지정하면 AI를 쓰는 QA와 전용 코드 지도에 함께 적용된다. ADE 1.2.0의 기본값은 Claude다. QA 명령의 `--provider` 옵션은 환경 변수보다 우선한다. 인증 오류가 나도 다른 공급자로 전환하지 않는다.

AI 실행은 macOS 또는 사용자 네임스페이스와 Bubblewrap을 지원하는 Linux에서 선택한 CLI로 실행한다. Claude는 `claude setup-token`으로 발급한 `CLAUDE_CODE_OAUTH_TOKEN`을 환경 변수나 Git에서 제외한 `.env.local`에 설정한다. 일반 Claude 로그인만으로는 격리된 ADE 실행에 인증되지 않는다. Codex는 `codex login`과 파일 기반 인증을 사용한다. 토큰을 소스나 명세에 적지 않는다. `pnpm ade qa check`와 기존 해설을 사용하는 수동 지도 생성에는 AI 인증이 필요 없다.

```sh
export ADE_AI_PROVIDER=claude
pnpm ade qa check --development
python3 -B scripts/code-map/finish.py
```

Academy-AX는 Python 호출 트리와 변경 비교를 유지하기 위해 7단계에서 전용 지도 생성기를 사용한다. 공급자 실행은 ADE에 맡긴다. 팀 Hermes의 모델 설정은 별도다.

## 앱 실행

앱은 빌드한 패키지를 사용한다. 패키지를 고치면 `pnpm build:packages`를 다시 실행한다.

```sh
pnpm build:packages
pnpm --filter @learning/studio dev   # http://localhost:4310
pnpm --filter @learning/learn dev    # http://localhost:4311
```

두 앱은 `contents/`의 수업을 같은 화면으로 실행한다. 첫 화면은 `exponential-01`이고, 다른 수업은 `/lessons/mixed-functions-01`처럼 주소에 수업 ID를 적어 연다. 새 수업 파일은 두 앱의 `lib/lessons.ts`에 등록한다. 로그인이 없으므로 외부에 공개하지 않는다. Studio 위쪽의 ‘새 수업’(`/new`)에서는 채팅으로 수업을 새로 만든다. Studio에서 적용한 내용은 아직 저장하지 않는다. 구조와 실패 처리는 [화면 설계](docs/designs/learning-preview.md)와 [채팅 제작 설계](docs/designs/learning-authoring.md)에 있다.

### Studio에 모델 연결

설정하지 않으면 Studio의 왼쪽 채팅은 ‘예시 요청’에 있는 문장에만 답한다. 자유롭게 쓴 요청을 처리하려면 둘 중 하나를 고른다.

**Codex CLI** — ChatGPT로 로그인한 Codex가 있으면 API 키 없이 쓴다. 이 컴퓨터에서 개발할 때만 쓴다. Codex CLI 0.180.0에서 확인했다.

```sh
codex login status                              # Logged in using ChatGPT
pnpm --filter @learning/studio dev:codex        # http://localhost:4310
STUDIO_GENERATOR=codex pnpm verify:model        # 정해 둔 요청 12개를 실제 모델로 확인한다
STUDIO_GENERATOR=codex pnpm verify:review 3     # 문구 검토 10개를 세 번 확인한다
```

**OpenAI API** — `apps/studio/.env.local`에 `OPENAI_API_KEY`를 적고 `pnpm --filter @learning/studio dev`를 실행한다. 여러 사람이 쓰는 서버에서는 이 방식을 쓴다.

- 요청을 보낼 때마다 교사의 문장과 수업 원본(정답 포함)이 OpenAI로 전송된다. 제안을 받으면 문구를 검토하느라 모델을 한 번 더 부른다. Codex는 ChatGPT 요금제의 한도를 쓰고, API는 사용료가 든다.
- 기본 모델은 `gpt-6.3-astra`이고 추론 강도는 `medium`이다. 모델은 `OPENAI_MODEL`로 바꾼다.
- `STUDIO_GENERATOR=scripted`를 적으면 키가 있어도 정해 둔 응답을 쓴다. `pnpm e2e`가 이 설정을 쓴다.

## 학습 패키지

`packages/`에 수업을 검증, 실행, 채점, 표시하는 패키지가 있다. [타입 관계와 호출 흐름](docs/architecture/learning-engine.md)부터 읽는다.

| 패키지                       | 책임                                             |
| ---------------------------- | ------------------------------------------------ |
| `@learning/contract`         | 수업 형식, 플러그인 계약, 수업 검증              |
| `@learning/runtime`          | 수업 실행과 채점                                 |
| `@learning/components-basic` | 텍스트, 슬라이더, 객관식. `/react`에 화면이 있다 |
| `@learning/components-math`  | 함수 그래프. `/react`에 화면이 있다              |
| `@learning/renderer-react`   | 화면 등록, 수업 표시, 답 제출 절차               |
| `@learning/answer-http`      | 답을 HTTP로 제출하고 서버에서 채점하는 규약      |
| `@learning/authoring`        | 수업의 부분 수정 제안, 검사, 변경 비교           |
| `@learning/llm-adapters`     | 모델 연결. OpenAI API와 Codex CLI                |

단위 테스트는 소스를 직접 사용하므로 빌드가 필요 없다. `pnpm build`는 패키지의 `dist/`와 두 앱을 만든다.

## 개발과 검증

[개발 규칙](AGENTS.md)에 따라 [기능 명세](docs/specs/README.md)를 먼저 작성한다.

| 명령                   | 확인할 내용                                              |
| ---------------------- | -------------------------------------------------------- |
| `pnpm check`           | TypeScript, ESLint, 제품 소스 순환 참조, Prettier        |
| `pnpm lint:cycles`     | 타입 참조와 재수출을 포함한 제품 소스의 정적 순환 검사   |
| `pnpm lint:duplicates` | 현재 제품 소스의 중복 검사                               |
| `pnpm lint:report`     | 복잡도와 중복 현황을 JSON으로 출력 (필수 검사 상세 내역) |
| `pnpm test`            | Vitest 테스트와 ADE의 누락된 테스트 판정                 |
| `pnpm e2e`             | 전체를 빌드하고 Chromium에서 tests/e2e 실행              |
| `pnpm ade qa check`    | 명세와 테스트 제목의 ID 대조, 미해결 버그 확인           |

제품 코드는 apps와 packages/*/src의 TypeScript 파일 중 테스트와 임시 코드, 선언 파일을 뺀 범위다. `pnpm lint`는 앱 경계와 제품 소스의 순환, 순수 계층의 시계·난수·네트워크 의존, 제품의 위험한 단언과 방치한 Promise를 검사한다. 포트는 이름이 Port로 끝나는 핵심 계층 인터페이스에서 readonly 함수 속성으로 선언한다.

`pnpm --silent lint:report`는 작업본을 HEAD와 비교한다. 기준을 지정하려면 `pnpm --silent lint:report HEAD~1`처럼 커밋을 넘긴다. 제품 함수의 복잡도 10, 중첩 3, 구문 12 초과와 현재 중복은 pnpm lint와 pnpm check에서 차단한다. 리포트도 현재 위반이 있으면 JSON 출력 후 실패한다. 기준 커밋은 리포트의 변화량 계산에만 사용한다. 중복은 주석과 서식을 제외한 연속 60토큰이 같은 구간이다. distinct는 서로 다른 중복 구간 수, added와 removed는 기준 대비 추가·해소된 사본 수다. 긴 복제 구간에서 서로 겹치는 여러 구간이 나올 수 있으므로 결함 수로 해석하지 않는다. locations는 현재 위치, examples는 증가한 구간의 예시다.

명세가 없어도 QA 검사는 통과할 수 있다. 테스트 실행 결과를 별도로 확인한다.

[브라우저 자율 탐색](.agents/skills/ade-develop/references/browser-qa.md)은 CI에서만 격리된 Learn 앱을 대상으로 실행한다. 개발 중에는 Playwright 회귀 시험을 사용한다. `--ai`는 명세와 화면의 글자를 선택한 AI 공급자의 CLI로 보낸다. 전송이 허용된 경우에만 사용한다.
