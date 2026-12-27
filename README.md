# Academy-AX

[개발자 코드 지도](docs/code-map.html) · 미커밋 파일을 포함한 로컬 코드의 기능별 호출 트리와 모듈 의존 관계에서 구현 코드, 상태 변화, 실패 처리와 테스트를 함께 읽을 수 있다. QA 후 `python3 -B scripts/code-map/finish.py`로 [코드 지도 갱신](scripts/code-map/README.md)

[업무 흐름도](docs/project-map.html) · 저장소에서 HTML을 브라우저로 열면 전체 구조와 업무별 처리 단계, 구현 파일, 설계와 명세를 확인할 수 있다.

[ADE](https://github.com/hsg2510/Auto-Develop-Everything/tree/5a5c9d93652242d5194e06d6344f916d80b43e66)의 개발 절차와 QA 도구를 사용한다. 앱 프레임워크는 아직 정하지 않았다.

## 최초 설치

Node.js 24.22.1 이상, pnpm 10.33.0과 `git clone --revision`을 지원하는 Git을 사용한다.

```sh
pnpm install --frozen-lockfile
pnpm setup:ade
```

설치 스크립트가 고정한 버전의 ADE를 `.ade/tools/source`에 빌드하고 Chromium을 설치한다. .ade 폴더를 지웠다면 설치 스크립트를 다시 실행한다.

## 개발과 검증

[개발 규칙](AGENTS.md)에 따라 [기능 명세](docs/specs/README.md)를 먼저 작성한다.

| 명령                | 확인할 내용                                    |
| ------------------- | ---------------------------------------------- |
| `pnpm check`        | TypeScript, ESLint, Prettier                   |
| `pnpm test`         | Vitest 테스트와 ADE의 누락된 테스트 판정       |
| `pnpm e2e`          | Chromium에서 tests/e2e 실행                    |
| `pnpm ade qa check` | 명세와 테스트 제목의 ID 대조, 미해결 버그 확인 |

명세가 없어도 QA 검사는 통과할 수 있다. 테스트 실행 결과를 별도로 확인한다.

[브라우저 QA](.agents/skills/ade-develop/references/qa.md)는 데이터 변경과 삭제가 가능한 격리된 앱에서만 실행한다. `--ai`는 명세와 화면의 글자를 Codex CLI로 보낸다. 전송이 허용된 경우에만 사용한다.
