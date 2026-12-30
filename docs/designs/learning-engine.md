# 학습 엔진 인터페이스 설계

- 관련 명세 [LEARN-ENGINE](../specs/learning-engine.md)
- 타입 관계와 호출 순서 [유스케이스별 흐름](../architecture/learning-engine.md)
- 설계 수준과 선택 이유 — **전체**. 새 패키지 네 개와 플러그인, 수업 검증, 실행, 채점의 공개 경계를 처음 정한다.
- 구현 진입 판정 — **진입 가능**. 선언을 실제 소스로 옮기고 구현 전에 타입 검사를 통과했다.

## 패키지와 의존 방향

```mermaid
flowchart LR
  Basic["components-basic"] --> Contract["contract"]
  Math["components-math"] --> Contract
  Runtime["runtime"] --> Contract
  Contract --> Zod["zod (peer)"]
```

| 패키지             | 소유하는 책임                                           | 소유하지 않는 책임                                             |
| ------------------ | ------------------------------------------------------- | -------------------------------------------------------------- |
| `contract`         | 수업 형식, 플러그인 계약과 등록, 수업 검증, 학생용 변환 | 실행 중 상태, 구체적인 문제 유형                               |
| `runtime`          | 변수 상태와 전이, 관찰값 갱신, 알림, 채점 진입점        | 제출 기록, 저장, 모델 호출                                     |
| `components-basic` | 텍스트, 슬라이더, 객관식의 속성과 채점 규칙             | 변수의 범위 검사                                               |
| `components-math`  | 지수함수 그래프의 속성과 관찰값 계산                    | 그래프 그리기. [`/react` 진입점](learning-preview.md)이 맡는다 |

두 컴포넌트 패키지는 `runtime`을 참조하지 않는다. 테스트에서 함께 조립할 때도 저장소 루트의 `tests/`를 사용한다.

## 인수 조건과 호출 계약

| 인수 조건 ID       | 호출자 → 책임 모듈        | 공개 진입점과 타입 선언 위치                                                        | 검증 방법                                              |
| ------------------ | ------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------ |
| LEARN-ENGINE-01–02 | 앱 → runtime              | `packages/runtime/src/runtime.ts` `createRuntime`, `types.ts` `LearningRuntime`     | unit. 예시 수업의 변수와 관찰값                        |
| LEARN-ENGINE-03    | runtime → contract        | `packages/contract/src/variable.ts` `normalizeVariable`                             | unit. 결정표와 1.2–5의 39개 격자값                     |
| LEARN-ENGINE-04–11 | 앱 → runtime              | `LearningRuntime.dispatch`, `subscribe`, `dispose`                                  | unit. 거부 전후의 snapshot 참조 비교                   |
| LEARN-ENGINE-12–13 | 앱·저작 → contract        | `packages/contract/src/validation.ts` `validateLesson`                              | unit. 결정표를 `it.each`로 실행                        |
| LEARN-ENGINE-14–15 | 서버 → contract → 학생 앱 | `AuthorLesson.toLearner`, `openLearnerLesson`                                       | unit. JSON 왕복과 문자열 검색                          |
| LEARN-ENGINE-16    | 서버 → runtime            | `packages/runtime/src/grading.ts` `gradeAnswer`                                     | unit. 결정표                                           |
| LEARN-ENGINE-17    | 앱 조립 코드 → contract   | `packages/contract/src/registry.ts` `createRegistry`                                | unit. 결정표                                           |
| LEARN-ENGINE-18–19 | 앱·교과 개발자 → contract | `packages/contract/src/define.ts` `defineComponent`                                 | unit. 테스트 폴더의 기하 플러그인                      |
| LEARN-ENGINE-20    | 외부 프로젝트 → 네 패키지 | 각 `package.json`의 `exports`                                                       | unit. 임시 프로젝트에 압축 파일 설치                   |
| LEARN-ENGINE-21    | runtime → components-math | `packages/components-math/src/function-graph.ts` `functionGraph`                    | unit. 0.5, 0, -2                                       |
| LEARN-ENGINE-22    | 교과 개발자 → contract    | `packages/contract/src/component.ts` `BindingNames`. [변경 설계](function-graph.md) | unit. 속성에 따라 연결 이름이 달라지는 시험용 컴포넌트 |

### defineComponent

- 입력과 전제 — 교과 개발자가 Zod 스키마와 순수 함수를 넘긴다. `derive`와 `grade`는 시간, 난수, 네트워크를 사용하지 않는다.
- 정상 결과와 값의 부재 — 속성 타입이 드러나지 않는 `ComponentDefinition`을 반환한다. 관찰값이 없는 컴포넌트에는 `derive`가, 문제가 아닌 컴포넌트에는 `createGrader`가 없다.
- 상태 소유자와 불변식 — 상태가 없다. `derive`의 예외와 JSON으로 표현할 수 없는 결과(`NaN`, 무한대)를 실패 결과로 바꾼다.

속성, 답, 정답은 모두 `unknown`으로 들어와 Zod를 통과한 뒤 개발자의 함수에 전달된다. 파싱한 값을 클로저에 보관하므로 `any`나 타입 단언 없이 서로 다른 속성 타입을 한 목록에 등록할 수 있다. 답과 정답의 스키마는 속성을 받는 함수다. 객관식은 이 방식으로 실제 선택지 ID만 허용한다.

속성 스키마는 `z.strictObject`로 만든다. 정의에 없는 속성을 버리는 `z.object`를 사용하면 검사를 통과한 원본 속성이 학생용 수업에 그대로 남는다. 엔진은 이 실수를 찾지 못한다.

### createRegistry

- 입력과 전제 — 앱이 신뢰하는 플러그인 목록 전체를 한 번에 넘긴다.
- 정상 결과와 값의 부재 — 변경할 수 없는 레지스트리를 반환한다. `lookup`은 없는 타입과 지원하지 않는 버전을 구분한다.
- 상태 소유자와 불변식 — 타입과 버전의 조합이 유일하다.

기준 문서의 `registry.register()`는 채택하지 않는다. 생성할 때 전체 목록을 받으면 등록 도중의 상태와 별도의 고정 절차가 없어진다.

### validateLesson, openLearnerLesson

- 입력과 전제 — 저장소, 네트워크, 모델에서 온 `unknown`이다. 정의에 없는 속성은 거부한다.
- 정상 결과와 값의 부재 — `AuthorLesson` 또는 `LearnerLesson`이다. 두 클래스는 비공개 필드를 가져 검증하지 않은 객체나 서로를 대신 넘기면 컴파일되지 않는다.
- 상태 소유자와 불변식 — 결과는 깊게 고정한 복사본이다. 입력 객체를 나중에 바꿔도 영향을 받지 않는다. 초깃값과 최댓값의 계산 오차도 정리한다. 검증할 때 찾은 컴포넌트를 결과에 담으므로 실행할 때 다른 레지스트리를 넘기는 실수가 없다.

검사 순서는 형식 버전 → 구조 → ID → 타입과 버전 → 속성 → 연결 → 변수 → 평가 → 초깃값 계산이다. 버전이나 구조가 틀리면 그 자리에서 멈춘다. 스키마를 적용하기 전에 100단계보다 깊거나 순환하는 값을 `malformed`로 거부한다. 이후 단계는 문제를 모두 모으되, 앞선 문제 때문에 생기는 문제는 다시 알리지 않는다.

### createRuntime

- 입력과 전제 — `LearnerLesson`만 받는다. 제작자용 수업은 `toLearner()`를 거친다. 검증 단계에서 초깃값 계산까지 확인했으므로 생성은 실패하지 않는다.
- 정상 결과와 값의 부재 — `dispatch`는 `changed`와 새 snapshot을 반환한다. 예외를 던지지 않는다.
- 상태 소유자와 불변식 — 변수는 `LearningRuntime`만 바꾼다. 모든 변수는 범위와 간격을 지키고, 관찰값은 항상 같은 snapshot의 변수로 계산한 값이다.

`dispatch`는 명령 검사 → 다음 변수 → 다음 관찰값 → snapshot 교체 → 알림 순서로 처리한다. snapshot을 교체하기 전에 실패하면 아무것도 바뀌지 않는다. 상태가 같으면 `snapshot()`은 같은 참조를 반환한다. React의 `useSyncExternalStore`에 그대로 연결할 수 있다.

간격은 나머지 연산으로 검사하지 않는다. 1.2–5를 0.1 간격으로 나눈 39개 값을 `(값 - 1.2) % 0.1`로 검사하면 36개가 거부됐다. 최솟값부터의 단계 번호를 반올림해 값을 다시 만들고 최솟값과 간격의 소수 자릿수에 맞춘 뒤, 입력과의 차이가 간격의 백만분의 1 이하인지 확인한다. 같은 39개가 모두 정확한 값으로 통과했다.

`contract`의 `observeComponent`가 연결된 변수를 읽어 관찰값을 계산한다. 검증과 실행이 이 함수를 함께 사용하므로 초깃값 검증과 실제 실행의 계산 방법이 같다. 플러그인이 순수 함수 규칙을 어겨 생성 중에 계산이 실패하면 예외를 던진다.

### gradeAnswer

- 입력과 전제 — `AuthorLesson`이 있어야 하므로 서버와 제작 검증에서만 호출할 수 있다. 답은 `unknown`이다.
- 정상 결과와 값의 부재 — 판정을 반환한다. 시도 횟수와 제출 기록은 다루지 않는다.
- 상태 소유자와 불변식 — 상태가 없다.

### 실패 처리

| 실패 조건                         | 호출자가 받는 결과                     | 실패 후 남는 상태        | 처리 주체와 복구 방법                               |
| --------------------------------- | -------------------------------------- | ------------------------ | --------------------------------------------------- |
| 플러그인 충돌                     | `PluginRegistrationError` 예외         | 레지스트리가 없다        | 앱 시작을 중단하고 개발자가 조립 코드를 고친다      |
| 잘못된 수업                       | `LessonIssue` 목록                     | 입력과 저장본을 유지한다 | 저작 계층이 위치와 이유를 알리고 다시 요청한다      |
| 허용하지 않은 변수 값             | `CommandRejection`                     | 이전 snapshot            | 화면이나 튜터가 거부 이유를 알린다                  |
| 실행 중 계산 실패                 | `derivationFailed`와 컴포넌트 ID, 원인 | 이전 snapshot            | 앱이 원인을 기록한다. 같은 명령을 재시도하지 않는다 |
| 알림 처리 중의 변경, 종료 후 변경 | `busy`, `disposed`                     | 현재 snapshot            | 호출자가 알림 밖에서 요청하거나 새로 실행한다       |
| 구독자의 예외                     | 명령은 성공, `onListenerError` 호출    | 새 snapshot              | 앱이 넘긴 함수가 기록한다                           |
| 잘못된 답                         | `invalidAnswer`와 위치                 | 제출로 세지 않는다       | 서버가 입력 오류로 응답한다                         |

등록 실패만 예외로 알린다. 앱을 조립하는 코드의 오류이며 실행 중 복구할 방법이 없기 때문이다.

`onListenerError`가 던진 예외는 무시한다. 이미 반영한 상태를 실패로 알리거나 나머지 구독자의 알림을 막지 않기 위해서다. 앱은 실패하지 않는 기록 함수를 넘겨야 한다.

플러그인의 `grade`가 던진 예외는 바꾸지 않고 `gradeAnswer`의 호출자에게 전달한다. 학생의 답이 아니라 플러그인 코드의 오류이므로 서버가 내부 오류로 처리한다. 상태가 없어 복구할 값도 없다.

## GoF 디자인 패턴 결정

- 인수 조건과 설계 문제 — LEARN-ENGINE-16, 18, 19에서 컴포넌트마다 계산과 채점이 다르다. LEARN-ENGINE-07–09에서 화면과 튜터가 상태 변화를 따로 받는다.
- 후보와 결정

| 후보             | 결정   | 근거                                                                                                           |
| ---------------- | ------ | -------------------------------------------------------------------------------------------------------------- |
| Strategy         | 채택   | 문제 유형을 추가할 때 `runtime`의 분기를 고치지 않는다. 대신 `defineComponent`에 제네릭 타입 네 개가 필요하다. |
| Observer         | 채택   | `runtime`이 화면을 모르고 알린다. 알림에 상태를 싣지 않고 `snapshot()`을 읽게 해 오래된 값을 전달하지 않는다.  |
| Command          | 미적용 | 실행 취소나 대기열이 없다. 구분 가능한 유니온 두 개로 충분하다.                                                |
| Abstract Factory | 미적용 | 플러그인은 완성된 정의 목록이다. 제품군을 생성하는 단계가 없다.                                                |
| State            | 미적용 | 실행 중과 종료 두 상태뿐이다. 조건 하나로 판단한다.                                                            |

- 역할과 협력 — Strategy는 `ComponentDefinition`, Context는 `LearningRuntime`과 `gradeAnswer`다. 구체적인 전략은 각 컴포넌트 패키지가 제공한다. Observer의 Subject는 `LearningRuntime`, Observer는 `subscribe`에 넘긴 함수다.
- 검증 시나리오 — 기하 플러그인을 추가하면서 `contract`와 `runtime`을 수정하지 않는다. 구독자가 실패해도 다음 구독자가 새 snapshot을 읽는다.

## 의존 관계와 영향 범위

- 의존 방향과 이유 — 이번 범위에는 외부 작업이 없어 포트를 만들지 않는다. 모델과 저장소 포트는 저작 단계에서 `authoring`이 소유한다. 시간과 난수도 사용하지 않는다.
- 호환성 — 기존 호출자가 없다. 팀 봇(`team/`)과 코드 지도는 새 패키지를 참조하지 않는다.
- 병렬 개발 — `contract`를 먼저 완성한다. 그 뒤 `runtime`, `components-basic`, `components-math`는 쓰기 경로가 겹치지 않는다. 수업 fixture와 통합 테스트는 `runtime` 담당이 소유한다.

### 저장소 설정 변경

| 파일                                     | 변경                                                | 이유                                                                    |
| ---------------------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------- |
| `pnpm-workspace.yaml`                    | `packages/*`와 Zod 버전 catalog 추가                | Zod 타입이 패키지 경계를 넘으므로 한 버전만 설치한다                    |
| 루트 `tsconfig.json`, `vitest.config.ts` | `@learning/source` 조건 추가                        | 개발할 때 빌드 없이 소스를 참조한다. 배포 파일에서는 이 조건을 제거한다 |
| 루트 `package.json`                      | `typecheck`에 패키지별 검사 추가, `build` 추가      | 기존 `pnpm check` 한 번으로 모두 검사한다                               |
| 패키지별 `tsconfig.json`                 | 루트 설정 상속, `lib`는 `es2022`, `types`는 빈 목록 | 루트 설정은 DOM을 허용해 엔진의 `document` 참조를 찾지 못한다           |
| `eslint.config.mjs`                      | 패키지별 금지 참조와 비공개 경로 참조 규칙          | 의존 방향을 검사한다                                                    |

Turborepo와 Changesets는 추가하지 않는다. `pnpm -r`이 의존 순서대로 빌드한다. 패키지는 모두 `private`이다.

## 구현 진입 전 검증 기록

| 검증 항목                  | 근거                                                                                                                                              |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 인수 조건과 검증 방법      | 통과. 01–22가 공개 진입점과 테스트에 연결됐다.                                                                                                    |
| GoF 패턴 결정              | 통과. Strategy와 Observer의 역할, 협력, 검증 시나리오를 적었다.                                                                                   |
| 상태 소유권과 불변식       | 통과. 상태는 `LearningRuntime`에만 있고 snapshot 교체 전후의 실패를 구분했다.                                                                     |
| 입력·결과·실패 처리        | 통과. 실패마다 결과, 남는 상태, 처리 주체를 적었다.                                                                                               |
| 의존 방향과 외부 작업 대체 | 통과. 순환이 없고 외부 작업이 없다.                                                                                                               |
| 호출자 영향과 작업 경계    | 통과. 기존 호출자가 없고 패키지별 쓰기 경로가 다르다.                                                                                             |
| 계약 선언 검사             | 통과. `packages/*/src`가 `pnpm typecheck`와 `pnpm lint` 대상이다. 잘못된 사용이 컴파일되지 않는지는 `tests/learning/type-safety.ts`에서 확인한다. |

- 미결정 사항과 해결 방법 — 계약을 막는 항목은 없다. 명세의 ‘결정되지 않은 것’은 저작과 튜터 단계에서 정한다.
