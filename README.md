# Academy-AX

[개발자 코드 지도](docs/code-map.html) · 미커밋 파일을 포함한 로컬 코드의 기능별 호출 트리와 모듈 의존 관계에서 구현 코드, 상태 변화, 실패 처리와 테스트를 함께 읽을 수 있다. QA 후 `python3 -B scripts/code-map/finish.py`로 [코드 지도 갱신](scripts/code-map/README.md)

[업무 흐름도](docs/project-map.html) · 저장소에서 HTML을 브라우저로 열면 전체 구조와 업무별 처리 단계, 구현 파일, 설계와 명세를 확인할 수 있다.

[ADE 0.5.0](https://github.com/hsg2510/Auto-Develop-Everything/tree/5ba1cdf1a7a6111094401dbb98a299d9e99e9c2d)의 개발 절차와 QA 도구를 사용한다. 앱은 Next.js로 만든다.

## 최초 설치

Node.js 24.22.1 이상, pnpm 10.33.0과 `git clone --revision`을 지원하는 Git을 사용한다.

```sh
pnpm install --frozen-lockfile
pnpm setup:ade
```

`pnpm setup:ade`는 이전 설치를 교체할 때도 사용한다. 고정한 원본을 별도 폴더에서 빌드하고 버전을 확인한 뒤 `.ade/tools/source`에 설치한다. 이전 설치는 `.ade/tools/previous.*`에 보관한다. CLI 패치나 `ade init` 재실행은 필요 없다. Codex와 Claude Code는 같은 개발 스킬을 사용한다. 공통 자료는 해당 버전의 배포본과 맞추고 명령 실행법과 7단계만 프로젝트에 맞게 유지한다.

## AI 공급자

`ADE_AI_PROVIDER`에 `claude` 또는 `codex`를 지정하면 브라우저 QA와 전용 코드 지도에 함께 적용된다. ADE 0.5.0의 기본값은 Claude다. QA 명령의 `--provider` 옵션은 환경 변수보다 우선한다. 인증 오류가 나도 다른 공급자로 전환하지 않는다.

AI 실행은 macOS에서 선택한 CLI만 설치해 사용한다. Claude는 `claude setup-token`으로 발급한 `CLAUDE_CODE_OAUTH_TOKEN`을 환경 변수나 Git에서 제외한 `.env.local`에 설정한다. 일반 Claude 로그인만으로는 격리된 ADE 실행에 인증되지 않는다. Codex는 `codex login`과 파일 기반 인증을 사용한다. 토큰을 소스나 명세에 적지 않는다. `pnpm ade qa check`와 기존 해설을 사용하는 수동 지도 생성에는 AI 인증이 필요 없다.

```sh
export ADE_AI_PROVIDER=claude
pnpm ade qa run http://127.0.0.1:3000 --ai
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

| 명령                | 확인할 내용                                    |
| ------------------- | ---------------------------------------------- |
| `pnpm check`        | TypeScript, ESLint, Prettier                   |
| `pnpm test`         | Vitest 테스트와 ADE의 누락된 테스트 판정       |
| `pnpm e2e`          | 전체를 빌드하고 Chromium에서 tests/e2e 실행    |
| `pnpm ade qa check` | 명세와 테스트 제목의 ID 대조, 미해결 버그 확인 |

명세가 없어도 QA 검사는 통과할 수 있다. 테스트 실행 결과를 별도로 확인한다.

[브라우저 QA](.agents/skills/ade-develop/references/qa.md)는 데이터 변경과 삭제가 가능한 격리된 앱에서만 실행한다. `--ai`는 명세와 화면의 글자를 선택한 AI 공급자의 CLI로 보낸다. 전송이 허용된 경우에만 사용한다.
