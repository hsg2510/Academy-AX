# 공용 Preview 인터페이스 설계

- 관련 명세 [LEARN-PREVIEW](../specs/learning-preview.md)
- 설계 수준과 선택 이유 — **전체**. 화면 패키지와 앱 두 개를 새로 만들고, 화면 등록과 답 제출의 경계를 처음 정한다.
- 구현 진입 판정 — **진입 가능**. 선언을 실제 소스로 작성하고 타입 검사를 통과했다.

## 패키지와 의존 방향

```mermaid
flowchart TD
  Studio["apps/studio"] --> BasicView["components-basic/react"]
  Learn["apps/learn"] --> BasicView
  Studio --> MathView["components-math/react"]
  Learn --> MathView
  Learn --> Http["answer-http"]
  BasicView --> Renderer["renderer-react"]
  MathView --> Renderer
  Renderer --> Runtime["runtime"]
  Http --> Runtime
  Runtime --> Contract["contract"]
```

앱은 `renderer-react`도 직접 참조한다. 그림에서는 화살표를 줄이려고 생략했다.

| 모듈                                     | 소유하는 책임                                        | 소유하지 않는 책임     |
| ---------------------------------------- | ---------------------------------------------------- | ---------------------- |
| `renderer-react`                         | 화면 등록, 수업 실행과 화면 연결, 제출 절차          | 계산, 채점, HTTP       |
| `components-basic/react`, `…-math/react` | 컴포넌트별 화면                                      | 변수의 범위 검사, 정답 |
| `answer-http`                            | 답을 주고받는 HTTP 형식. 서버 처리기와 브라우저 함수 | 채점 규칙, 제출 기록   |
| `apps/studio`, `apps/learn`              | 플러그인과 화면 선택, 수업 읽기, 새로 시작           | 화면과 엔진의 규칙     |
| `contents`                               | 두 앱이 실행하는 수업 원본                           | 학생용 변환            |

### 기술 선택

- **Next.js 16** — 정답을 서버에만 두려면 앱마다 서버가 필요하다. 서버 컴포넌트가 학생용 수업만 브라우저에 넘기고 라우트 처리기가 채점한다. Vite로 만들면 서버와 개발용 중계를 따로 조립해야 한다. 라이선스는 MIT다.
- **앱별 채점 주소** — 설계 기준의 두 후보 가운데 별도 `apps/api` 대신 각 앱의 라우트를 쓴다. 아직 공유할 저장소가 없어 앱이 서로 통신할 이유가 없다. 처리기는 `answer-http` 하나를 함께 쓰므로 나중에 옮겨도 규약은 같다.
- **Studio의 채점** — 4단계에서 채점 주소를 없애고 교사의 브라우저에서 채점하도록 바꿨다. 이유는 [채팅 제작 설계](learning-authoring.md)에 있다. 아래에서 서버 채점과 `answer-http`를 설명하는 내용은 Learn에만 해당한다.
- **`/react` 진입점** — 화면을 별도 패키지로 나누지 않고 컴포넌트 패키지의 두 번째 진입점으로 둔다. 속성 스키마를 정의와 화면이 함께 쓰며 밖으로 공개하지 않아도 된다. `react`와 `renderer-react`는 선택적 peer라 엔진만 쓰는 프로젝트에는 설치되지 않는다.
- **SVG 그래프** — 축, 곡선, 점만 그리므로 시각화 라이브러리를 쓰지 않는다. 끌어서 조작하는 기능을 추가할 때 다시 평가한다.

## 인수 조건과 호출 계약

| 인수 조건 ID                           | 호출자 → 책임 모듈                | 공개 진입점과 타입 선언 위치                                           | 검증 방법                                         |
| -------------------------------------- | --------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------- |
| LEARN-PREVIEW-01–02, 04, 18, 21, 25–27 | 사용자 → 앱 → renderer-react      | `packages/renderer-react/src/learning-view.tsx` `LearningView`         | e2e. 실제로 빌드한 두 앱                          |
| LEARN-PREVIEW-03, 14–15                | 앱 → renderer-react               | `LearningView`, `session.ts` `openLessonSession`                       | unit. jsdom에서 조작하고 엔진 값과 비교           |
| LEARN-PREVIEW-05                       | 사용자 → 앱 → answer-http         | `apps/learn/app/api/lessons/[lessonId]/answers/route.ts`               | e2e                                               |
| LEARN-PREVIEW-06–09, 22                | components-basic → renderer-react | `submission.tsx` `useSubmission`, `SubmissionStatus`                   | unit. 완료 시점을 정할 수 있는 채점 함수를 넘긴다 |
| LEARN-PREVIEW-10                       | Learn 서버 → 학생 브라우저        | `apps/learn/app/lessons/[lessonId]/page.tsx`                           | e2e. 모든 응답 본문을 검색한다                    |
| LEARN-PREVIEW-11, 23                   | 브라우저 ↔ 서버                   | `packages/answer-http/src/handler.ts`, `client.ts`                     | unit. `Request`를 직접 넘긴다                     |
| LEARN-PREVIEW-12–13                    | 앱 조립 코드 → renderer-react     | `openLessonSession`, `registry.ts` `createViewRegistry`                | unit                                              |
| LEARN-PREVIEW-16–17, 24                | components-math 내부              | `packages/components-math/src/react/number-text.ts`, `graph-layout.ts` | unit. 순수 함수                                   |
| LEARN-PREVIEW-19                       | 교과 개발자 → renderer-react      | `view.ts` `defineView`                                                 | unit. 테스트 폴더의 기하 화면                     |
| LEARN-PREVIEW-20                       | 외부 프로젝트 → 여섯 패키지       | 각 `package.json`의 `exports`                                          | unit. 임시 프로젝트에 압축 파일 설치              |
| LEARN-PREVIEW-28                       | 사용자 → 앱 → answer-http         | `apps/*/lib/lessons.ts` `findLesson`. [변경 설계](function-graph.md)   | e2e                                               |

### defineView, createViewRegistry

- 입력과 전제 — 컴포넌트 정의에 쓴 것과 같은 속성 스키마, 연결 이름, 관찰값 스키마와 React 컴포넌트를 받는다.
- 정상 결과와 값의 부재 — 속성 타입을 감춘 `ComponentView`다. `lookup`은 화면이 없으면 `undefined`를 반환한다.
- 상태 소유자와 불변식 — 상태가 없다. 타입과 버전의 조합이 유일하다.

### openLessonSession

- 입력과 전제 — 서버에서 받은 `unknown`이다. 엔진의 검증과 화면 유무 확인을 모두 통과해야 실행한다.
- 정상 결과와 값의 부재 — `LessonSession` 또는 열 수 없는 모든 이유다. 엔진 검증에 실패하면 화면은 확인하지 않는다.
- 상태 소유자와 불변식 — 호출할 때마다 새 `LearningRuntime`과 새 `key`를 만든다. 새로 시작은 이 함수를 다시 호출하는 것이다. 엔진의 `reset`은 변수만 되돌리고 고른 답은 화면에 남기므로 쓰지 않는다.

### LearningView

- 입력과 전제 — `LessonSession`과 앱이 제공하는 `SubmitAnswer`다.
- 정상 결과와 값의 부재 — 수업의 순서대로 화면을 표시한다.
- 상태 소유자와 불변식 — 변수와 관찰값은 엔진만 가진다. 화면은 `useSyncExternalStore`로 읽기만 한다. 고른 답과 판정은 문제 화면이 가지며 `key`가 바뀌면 함께 사라진다.

그래프의 곡선에는 관찰점보다 촘촘한 값이 필요하다. 화면이 식을 다시 쓰지 않도록 엔진의 관찰값 계산에 쓰는 `exponential` 함수를 같은 패키지 안에서 가져온다.

### FunctionPlot

함수를 그리는 모든 화면이 함께 쓰는 그래프다. `packages/components-math/src/react/function-plot.tsx`에 있으며 패키지 밖으로 공개하지 않는다. 다른 교과의 패키지가 필요로 할 때 공개 여부를 정한다.

- 입력과 전제 — 선의 목록과 화면에 항상 포함할 y값을 받는다. 선마다 그릴 함수 `evaluate`, 관찰점, 함수식 `formula`가 있다. 함수식은 필수라서 빠뜨리면 타입 검사가 실패한다. `evaluate`는 정의되지 않은 x에서 유한하지 않은 수를 반환한다.
- 정상 결과와 값의 부재 — 두 축과 눈금을 하나씩 그리고 선마다 관찰점과 함수식을 그린다. 여러 선의 함수식을 놓는 방법은 [변경 설계](function-graph.md)에 있다. 정의되지 않은 구간은 그리지 않는다. `1/x`처럼 중간에 끊어진 함수는 아직 지원하지 않는다.
- 상태 소유자와 불변식 — 상태가 없다. 함수마다 다른 것은 `evaluate`와 `formula`뿐이므로 상속이나 함수별 분기를 두지 않는다.

### createAnswerHandler, createAnswerClient

- 입력과 전제 — 처리기는 `AuthorLesson`이 있어야 만들 수 있으므로 서버에서만 쓴다. 요청 본문은 `unknown`으로 읽어 검증한다.
- 정상 결과와 값의 부재 — 판정은 `{ verdict }`, 거부는 `{ code }`다. 정답, 힌트, 해설은 응답하지 않는다.
- 상태 소유자와 불변식 — 상태가 없다. 제출 횟수를 세지 않는다.

`SubmitAnswer`는 사용하는 쪽인 `renderer-react`가 정의한다. `answer-http`는 이를 참조하지 않고 구조가 같은 함수를 반환한다. 서버가 화면 패키지를 설치하지 않게 하기 위해서이며, 두 타입이 어긋나면 앱의 타입 검사가 실패한다.

### 실패 처리

| 실패 조건                       | 호출자가 받는 결과                | 실패 후 남는 상태    | 처리 주체와 복구 방법                                  |
| ------------------------------- | --------------------------------- | -------------------- | ------------------------------------------------------ |
| 화면 중복 등록                  | 예외                              | 레지스트리가 없다    | 앱 시작을 중단하고 개발자가 조립 코드를 고친다         |
| 잘못된 수업 파일                | 서버에서 예외                     | 앱을 빌드하지 못한다 | 개발자가 수업 파일을 고친다                            |
| 화면 누락, 수업과 화면의 불일치 | `missingView`, `incompatibleView` | 실행하지 않는다      | 앱이 수업을 열 수 없다고 알리고 원인을 기록한다        |
| 엔진이 변수 변경을 거부         | 화면의 `alert` 문구               | 이전 값              | 사용자가 다른 값을 고른다. 계산 실패의 원인은 기록한다 |
| 채점 서버 연결 실패, 10초 초과  | `unavailable`                     | 고른 답을 유지한다   | 사용자가 다시 제출한다                                 |
| 서버가 답을 거부                | `rejected`                        | 고른 답을 유지한다   | 사용자가 답을 바꾼다                                   |
| 채점 중 새로 시작               | 없음                              | 새 실행의 처음 상태  | 늦게 온 판정은 사라진 화면의 것이므로 표시하지 않는다  |
| 플러그인의 관찰값 형식 불일치   | 그리는 도중 예외                  | 엔진 상태는 유지한다 | 배포한 코드의 오류다. 앱의 오류 화면이 나온다          |

## GoF 디자인 패턴 결정

- 인수 조건과 설계 문제 — LEARN-PREVIEW-12, 19에서 컴포넌트마다 화면이 다르다. LEARN-PREVIEW-05, 08에서 채점 방법이 화면 밖에 있다.
- 후보와 결정

| 후보     | 결정   | 근거                                                                                                        |
| -------- | ------ | ----------------------------------------------------------------------------------------------------------- |
| Strategy | 채택   | 새 교과의 화면을 추가할 때 `LearningView`의 분기를 고치지 않는다. 엔진의 `defineComponent`와 같은 방식이다. |
| Observer | 재사용 | 엔진의 `subscribe`를 React에 연결한다. 화면에 상태 복사본을 두지 않는다.                                    |
| Adapter  | 채택   | `createAnswerClient`가 HTTP 상태와 연결 오류를 두 가지 실패로 바꾼다. 테스트에서는 함수 하나로 대체한다.    |
| Facade   | 채택   | `openLessonSession`이 검증, 화면 확인, 실행을 묶는다. 두 앱이 같은 순서를 반복하지 않는다.                  |
| State    | 미적용 | 제출 상태는 네 가지이고 전이가 한 함수에 있다. 구분 가능한 유니온으로 충분하다.                             |

- 역할과 협력 — Strategy는 `ComponentView`, Context는 `LearningView`다. `openLessonSession`이 수업의 타입과 버전으로 전략을 고르고 속성을 묶는다.
- 검증 시나리오 — 기하 화면을 추가하면서 `renderer-react`를 수정하지 않는다. 채점 함수만 바꿔 성공, 실패, 지연을 재현한다.

## 의존 관계와 영향 범위

- 의존 방향과 이유 — 채점은 화면이 정의한 `SubmitAnswer`로만 요청한다. HTTP 전송은 `createAnswerClient`의 두 번째 인자로 대체한다.
- 호환성 — `contract`와 `runtime`의 공개 계약은 그대로다. `components-basic`과 `components-math`에는 `./react`, `./styles.css` 진입점이 추가되며 기본 진입점은 React를 참조하지 않는다. LEARN-ENGINE-20의 배포 진입점 검사는 두 진입점을 허용하도록 고친다.
- 병렬 개발 — 한 사람이 순서대로 작업한다.

### 저장소 설정 변경

| 파일                               | 변경                                                           | 이유                                                                        |
| ---------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `pnpm-workspace.yaml`              | `apps/*`와 React, Next.js 버전 catalog 추가                    | React가 두 벌 설치되면 화면이 동작하지 않는다                               |
| 루트 `package.json`                | `e2e`가 먼저 빌드한다. 패키지만 빌드하는 `build:packages` 추가 | 앱은 배포와 같은 `dist/`를 사용한다. 단위 테스트에서는 앱을 빌드하지 않는다 |
| `packages/components-*/src/react/` | 별도 `tsconfig.json`                                           | 기본 진입점에서는 DOM과 JSX를 계속 금지한다                                 |
| `eslint.config.mjs`                | 새 패키지와 앱의 참조 규칙, React Hooks 규칙                   | 의존 방향과 훅 사용 규칙을 검사한다                                         |

## 구현 진입 전 검증 기록

| 검증 항목                  | 근거                                                                                                          |
| -------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 인수 조건과 검증 방법      | 통과. 01–28이 공개 진입점과 테스트에 연결됐다.                                                                |
| GoF 패턴 결정              | 통과. 채택한 패턴의 역할과 검증 시나리오를 적었다.                                                            |
| 상태 소유권과 불변식       | 통과. 변수는 엔진, 고른 답과 판정은 문제 화면이 소유한다. 새로 시작하면 둘 다 버린다.                         |
| 입력·결과·실패 처리        | 통과. 실패마다 결과, 남는 상태, 처리 주체를 적었다.                                                           |
| 의존 방향과 외부 작업 대체 | 통과. 순환이 없다. 채점과 HTTP 전송을 함수로 대체한다.                                                        |
| 호출자 영향과 작업 경계    | 통과. 기존 호출자는 `tests/learning/`뿐이며 기본 진입점의 계약은 그대로다.                                    |
| 계약 선언 검사             | 통과. `renderer-react`와 `answer-http`에서 `tsc --noEmit`을 실행했다. 앱과 화면은 구현하면서 추가로 검사한다. |

- 미결정 사항과 해결 방법 — 계약을 막는 항목은 없다. 오답의 재제출 횟수는 학습 기록을 저장하는 단계에서 정한다.
