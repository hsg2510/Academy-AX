# 구현 전에 확인할 규칙

코드를 쓰기 전에 변경할 모듈, 상태를 바꿀 객체, 호출자가 받을 결과와 실패 처리 방식을 먼저 정한다.

## 개발 절차

코드를 쓰거나 고칠 때는 [ade-develop skill](.agents/skills/ade-develop/SKILL.md)과 [프로젝트 실행 규칙](.ade/develop.md)을 따른다. 7단계는 아래의 Academy-AX 전용 생성기를 사용한다. 명세 → 인터페이스 설계(IOD) → 테스트와 구현 → 품질 검사와 리팩토링 → QA → 버그의 회귀 테스트 → 코드 지도 갱신 순서로 진행한다.

- 기능 명세는 `docs/specs/`에 둔다. 동작을 바꾸면 명세를 먼저 고친다.
- 구현 전에 스킬의 규모별 IOD 기준을 적용한다. 전체·변경 설계는 `docs/designs/`에 두고 구현 진입 조건을 확인한다.
- 테스트 제목에 증명하는 인수 조건이나 버그의 ID를 적는다.
- `docs/qa/`는 `pnpm ade qa`가 관리한다. 상태를 손으로 바꾸지 않는다.

## 모듈과 상태의 소유권

- 모듈은 공개 진입점으로 사용하고 순환 참조를 피한다.
- 상태 변경과 불변식 검사는 해당 상태를 소유한 도메인 객체에 둔다.
- 애플리케이션 계층이 유스케이스와 외부 작업에 필요한 포트를 정의한다. 외부 SDK와 시스템 시계는 어댑터로 주입한다.
- 공개 API는 필요한 결과만 반환하고 변경 가능한 내부 컬렉션을 노출하지 않는다.

## 함수와 클래스의 크기

| TypeScript 적용 범위                                 | 함수 줄 수 | 순환 복잡도 | 중첩 깊이 | 매개변수 수 |
| ---------------------------------------------------- | ---------: | ----------: | --------: | ----------: |
| 일반 코드                                            |         30 |          15 |         4 |           5 |
| 전체 저장소의 `__tests__/**`, `*.test.*`, `*.spec.*` |  제한 없음 |          23 |         5 |           6 |

- 제품 코드(apps와 packages/*/src의 일반 TypeScript)는 더 엄격하게 함수당 복잡도 10, 중첩 3, 구문 12까지 허용한다. 주석과 서식을 제외한 연속 60토큰 중복은 pnpm lint에서 차단한다.
- 첫 행은 테스트와 `testing/`, `temp/` 하위 경로를 제외한다.
- 함수 줄 수는 빈 줄과 주석 전용 줄을 뺀다. **클래스는 테스트를 포함해 최대 500줄**이며 주석 전용 줄만 빼고 빈 줄은 센다.
- 분기가 많아지면 정책 판단과 실행을 분리한다. 인자가 많아지면 호출자가 함께 다루는 값만 하나의 입력으로 묶는다. 줄 수를 맞추려고 관련 없는 작업을 한 함수로 옮기지 않는다.

## 데이터 계약과 비동기 흐름

- **외부 입력**은 경계에서 `unknown`으로 받아 검증한 뒤 내부 타입으로 변환한다. `any`, 이중 단언(`as unknown as T`), non-null 단언(`!`)으로 검증을 건너뛰지 않는다.
- **값의 부재**를 API에서 정의한다. 선택 속성의 생략과 명시적 `undefined`를 구분한다. 배열·사전 조회에 실패했을 때 누가 처리할지 정한다.
- **상태별 결과**는 구분 가능한 유니온이나 `as const`로 표현한다. 일반 코드에서 TypeScript `enum`을 쓰지 않는다. 유니온을 `switch`로 처리할 때 모든 경우를 다룬다.
- **비동기 작업**은 완료를 기다리고 실패를 처리할 주체를 정한다. 호출자가 완료를 기다려야 하면 `Promise`를 반환한다. 반환값을 무시하는 콜백에 `async` 함수를 직접 넘기지 않는다.

## 검증

작업을 마칠 때 `pnpm check`(typecheck, lint, format:check)와 `pnpm test`를 실행한다. 화면이 바뀌었으면 `pnpm e2e`도 실행한다. 마지막으로 `pnpm ade qa check`에서 남은 일이 없는지 확인한다. 이 명령은 테스트 제목에서 ID를 찾으므로 테스트 실행 결과는 따로 확인한다. QA와 회귀 검증을 마친 뒤 최종 단계로 `python3 -B scripts/code-map/finish.py`를 실행한다. 이 명령이 품질 검사와 모든 테스트, QA 판정을 다시 확인한 뒤 코드 지도를 갱신한다. 실패하면 원인을 해결하고 다시 실행한다.

<!-- context7 -->

Use Context7 MCP to fetch current documentation whenever the user asks about a library, framework, SDK, API, CLI tool, or cloud service -- even well-known ones like React, Next.js, Prisma, Express, Tailwind, Django, or Spring Boot. This includes API syntax, configuration, version migration, library-specific debugging, setup instructions, and CLI tool usage. Use even when you think you know the answer -- your training data may not reflect recent changes. Prefer this over web search for library docs.

Do not use for: refactoring, writing scripts from scratch, debugging business logic, code review, or general programming concepts.

## Steps

1. Always start with `resolve-library-id` using the library name and the user's question, unless the user provides an exact library ID in `/org/project` format
2. Pick the best match (ID format: `/org/project`) by: exact name match, description relevance, code snippet count, source reputation (High/Medium preferred), and benchmark score (higher is better). If results don't look right, try alternate names or queries (e.g., "next.js" not "nextjs", or rephrase the question). Use version-specific IDs when the user mentions a version
3. `query-docs` with the selected library ID and the user's full question (not single words)
4. Answer using the fetched docs

 <!-- context7 -->
