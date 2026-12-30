# 새 수업 만들기 인터페이스 설계

- 관련 명세 [LEARN-CREATE](../specs/learning-creation.md)
- 설계 수준과 선택 이유 — **변경**. [채팅 제작 설계](learning-authoring.md)의 패키지와 의존 방향을 유지하고 `authoring`의 공개 계약에 새 수업을 추가한다. Studio의 상태에 ‘아직 수업이 없음’이 생긴다.
- 구현 진입 판정 — **진입 가능**. 계약을 소스로 선언하고 타입 검사를 통과했다.

## 주요 결정

- **수업 전체를 한 번에 받는다.** 빈 수업에 추가 명령을 쌓으면 명령 20개 한도에 걸리고 순서를 가리키는 ID를 매번 적어야 한다. 새 수업에는 지켜야 할 기존 내용이 없으므로 명령으로 범위를 좁힐 이유가 없다.
- **모델이 정하지 않는 값은 응답 형식에 없다.** 수업 ID, 형식 버전, 튜터 정책은 코드가 넣는다. 응답에 적으면 거부한다.
- **요청에 맞는 응답만 받는다.** 새 수업에는 `create`와 `question`, 부분 수정에는 `edit`와 `question`만 허용한다. 모델에 보내는 응답 형식과 `authoring`의 검사를 모두 나눈다. 연 수업이 통째로 바뀌는 일을 막는다.
- **검사는 부분 수정과 같은 함수를 쓴다.** 개수 한도, 수업 검증, 범위 끝 계산의 순서가 같다.
- **맞지 않게 된 기존 문장은 고치지 않는다.** 범위를 바꾸면 ‘밑을 0.5로 맞추세요’ 같은 안내문을 지킬 수 없게 되기도 한다. 모델이 스스로 고치면 요청하지 않은 문제까지 바뀐다. 지시문에서 그대로 두게 하고, 문구 검토가 교사에게 알리게 한다.
- **ID는 서버가 만든다.** 저장소가 없어 겹치는지 확인할 곳이 없으므로 무작위로 만든다.
- **‘새 수업’은 화면을 새로 연다.** `/new`로 이동하면 채팅과 미리보기가 모두 처음 상태가 된다. 적용했거나 결정하지 않은 내용이 있으면 사라지기 전에 묻는다.

## 인수 조건과 호출 계약

| 인수 조건 ID                       | 호출자 → 책임 모듈  | 공개 진입점과 타입 선언 위치                                                                                     | 검증 방법                            |
| ---------------------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| LEARN-CREATE-02, 06, 07            | 서버 → authoring    | `packages/authoring/src/types.ts` `Authoring.create`, `CreateRequest`. `commands.ts` `Generation`의 `create`     | unit. 생성기를 함수로 대체한다       |
| LEARN-CREATE-09                    | 브라우저 ↔ 서버     | `apps/studio/lib/proposal-handler.ts` `createProposalHandler`. 본문의 `lesson`이 `null`                          | unit. `Request`를 직접 넘긴다        |
| LEARN-CREATE-10                    | 서버 → llm-adapters | `GenerationContext.lesson`이 `null`. `wire.ts` `replySchema`, `readReply`, `instructions.ts` `writeInstructions` | unit. `fetch`와 실행 파일을 대체한다 |
| LEARN-CREATE-12                    | Studio → authoring  | `packages/authoring/src/compare.ts` `compareLessons`의 `before`가 `undefined`                                    | unit                                 |
| LEARN-CREATE-01, 03–05, 08, 11, 13 | 교사 → Studio       | `apps/studio/app/new/page.tsx`, `studio.tsx`, `lib/draft-state.ts`                                               | e2e. 빌드한 앱                       |

### Authoring.create

- 입력과 전제 — 요청 문장과 새 수업에 붙일 ID다. ID의 형식은 `validateLesson`이 검사한다.
- 정상 결과와 값의 부재 — `propose`와 같은 `EditOutcome`이다. 제안 또는 되묻는 말이다.
- 상태 소유자와 불변식 — 상태가 없다. 제안은 언제나 `validateLesson`을 통과한 `AuthorLesson`이다.

### Studio의 수업 상태

- `DraftState.lesson`은 첫 제안을 적용하기 전까지 `undefined`다. ‘적용’에서만 값이 생긴다. ‘버리기’는 `undefined`로 되돌린다.
- 요청을 보낼 때 `lesson`이 없으면 새 수업, 있으면 부분 수정이다. 요청의 종류를 따로 저장하지 않는다.

| 실패 조건                    | 호출자가 받는 결과     | 실패 후 남는 상태    | 처리 주체와 복구 방법                         |
| ---------------------------- | ---------------------- | -------------------- | --------------------------------------------- |
| 생성기의 예외                | `generationFailed`     | 빈 화면과 대화       | 교사가 다시 보낸다                            |
| 응답 형식이나 수업 검사 실패 | 이유 코드와 위치, 설명 | 빈 화면과 대화       | 채팅에 이유를 보여 준다. 교사가 요청을 고친다 |
| 서버 연결 실패, 60초 초과    | `unavailable`          | 입력한 요청, 빈 화면 | 교사가 다시 보낸다                            |

## GoF 디자인 패턴 결정

- 인수 조건과 설계 문제 — LEARN-CREATE-06에서 새 수업과 부분 수정의 검사 순서가 같아야 한다.
- 후보와 결정 — `GenerationPort`의 **Adapter**와 `createAuthoring`의 **Facade**를 그대로 쓴다. Template Method는 쓰지 않는다. 다른 단계는 응답을 수업으로 바꾸는 한 곳뿐이라 함수를 나눠 부르면 된다. Builder도 쓰지 않는다. 수업을 한 번에 받아 한 번에 검사한다.
- 역할과 협력 — `createProposalHandler`가 `lesson`의 유무로 `create`나 `propose`를 고른다. 둘 다 같은 포트를 부른다.
- 검증 시나리오 — 생성기를 예외, 다른 종류의 응답, 정상 수업을 돌려주는 함수로 바꿔 결과를 비교한다.

## 의존 관계와 영향 범위

- 의존 방향과 이유 — 달라지지 않는다. 새 외부 작업이 없다.
- 호환성 — `GenerationContext.lesson`에 `null`이 추가된다. 구현체는 고정 응답, OpenAI, Codex 셋이고 함께 고친다. `compareLessons`의 첫 인자에 `undefined`가 추가된다. 기존 호출은 그대로 동작한다. 제안 주소는 `null`을 새 수업으로 읽는다. 지금까지 `null`은 400이었다.
- 병렬 개발 — 한 사람이 순서대로 작업한다.

## 구현 진입 전 검증 기록

| 검증 항목                  | 근거                                                                                              |
| -------------------------- | ------------------------------------------------------------------------------------------------- |
| 인수 조건과 검증 방법      | 통과. 01–13이 공개 진입점과 테스트에 연결됐다.                                                    |
| GoF 패턴 결정              | 통과. 기존 Adapter와 Facade의 역할을 유지한다.                                                    |
| 상태 소유권과 불변식       | 통과. 수업의 유무는 `draft-state.ts`만 바꾼다.                                                    |
| 입력·결과·실패 처리        | 통과. 실패마다 결과와 남는 상태를 적었다.                                                         |
| 의존 방향과 외부 작업 대체 | 통과. 생성기는 함수 하나로 대체한다.                                                              |
| 호출자 영향과 작업 경계    | 통과. `GenerationPort`의 구현체 셋, `compareLessons`의 호출자 `change-card.tsx`를 확인했다.       |
| 계약 선언 검사             | 통과. `packages/authoring`, `packages/llm-adapters`, `apps/studio`에서 `tsc --noEmit`을 실행했다. |

- 미결정 사항과 해결 방법 — 계약을 막는 항목은 없다.
