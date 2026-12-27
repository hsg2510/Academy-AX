# 학습 엔진 인터페이스 설계

- 관련 명세 [LEARN-ENGINE](../specs/learning-engine.md)
- 타입 관계와 호출 순서 [유스케이스별 흐름](../architecture/learning-engine.md)
- 설계 수준과 선택 이유 — **전체**. 새 패키지 네 개와 플러그인, 수업 검증, 실행, 채점의 공개 경계를 처음 정한다.
- 구현 진입 판정 — **보류**. 계약은 확정했고 임시 폴더에서 타입 검사를 통과했다. 워크스페이스와 Zod를 설치해 선언을 실제 소스로 옮기는 일이 남았다.

## 패키지와 의존 방향

```mermaid
flowchart LR
  Basic["components-basic"] --> Contract["contract"]
  Math["components-math"] --> Contract
  Runtime["runtime"] --> Contract
  Contract --> Zod["zod (peer)"]
```

| 패키지             | 소유하는 책임                                           | 소유하지 않는 책임               |
| ------------------ | ------------------------------------------------------- | -------------------------------- |
| `contract`         | 수업 형식, 플러그인 계약과 등록, 수업 검증, 학생용 변환 | 실행 중 상태, 구체적인 문제 유형 |
| `runtime`          | 변수 상태와 전이, 관찰값 갱신, 알림, 채점 진입점        | 제출 기록, 저장, 모델 호출       |
| `components-basic` | 텍스트, 슬라이더, 객관식의 속성과 채점 규칙             | 변수의 범위 검사                 |
| `components-math`  | 지수함수 그래프의 속성과 관찰값 계산                    | 그래프 그리기                    |

두 컴포넌트 패키지는 `runtime`을 참조하지 않는다. 테스트에서 함께 조립할 때도 저장소 루트의 `tests/`를 사용한다.

## 인수 조건과 호출 계약

| 인수 조건 ID       | 호출자 → 책임 모듈        | 공개 진입점과 타입 선언 위치                                         | 검증 방법                            |
| ------------------ | ------------------------- | -------------------------------------------------------------------- | ------------------------------------ |
| LEARN-ENGINE-01–02 | 앱 → runtime              | `packages/runtime/src/runtime.ts` `createRuntime`, `LearningRuntime` | unit. 예시 수업의 변수와 관찰값      |
| LEARN-ENGINE-03    | runtime → contract        | `packages/contract/src/lesson.ts` `normalizeVariable`                | unit. 결정표와 1.2–5의 39개 격자값   |
| LEARN-ENGINE-04–11 | 앱 → runtime              | `LearningRuntime.dispatch`, `subscribe`, `dispose`                   | unit. 거부 전후의 snapshot 참조 비교 |
| LEARN-ENGINE-12–13 | 앱·저작 → contract        | `packages/contract/src/lesson.ts` `validateLesson`                   | unit. 결정표를 `it.each`로 실행      |
| LEARN-ENGINE-14–15 | 서버 → contract → 학생 앱 | `AuthorLesson.toLearner`, `openLearnerLesson`                        | unit. JSON 왕복과 문자열 검색        |
| LEARN-ENGINE-16    | 서버 → runtime            | `packages/runtime/src/grading.ts` `gradeAnswer`                      | unit. 결정표                         |
| LEARN-ENGINE-17    | 앱 조립 코드 → contract   | `packages/contract/src/registry.ts` `createRegistry`                 | unit. 결정표                         |
| LEARN-ENGINE-18–19 | 앱·교과 개발자 → contract | `packages/contract/src/component.ts` `defineComponent`               | unit. 테스트 폴더의 기하 플러그인    |
| LEARN-ENGINE-20    | 외부 프로젝트 → 네 패키지 | 각 `package.json`의 `exports`                                        | unit. 임시 프로젝트에 압축 파일 설치 |

### defineComponent

- 입력과 전제 — 교과 개발자가 Zod 스키마와 순수 함수를 넘긴다. `derive`와 `grade`는 시간, 난수, 네트워크를 사용하지 않는다.
- 정상 결과와 값의 부재 — 속성 타입이 드러나지 않는 `ComponentDefinition`을 반환한다. 관찰값이 없는 컴포넌트에는 `derive`가, 문제가 아닌 컴포넌트에는 `createGrader`가 없다.
- 상태 소유자와 불변식 — 상태가 없다. `derive`의 예외와 JSON으로 표현할 수 없는 결과(`NaN`, 무한대)를 실패 결과로 바꾼다.

속성, 답, 정답은 모두 `unknown`으로 들어와 Zod를 통과한 뒤 개발자의 함수에 전달된다. 파싱한 값을 클로저에 보관하므로 `any`나 타입 단언 없이 서로 다른 속성 타입을 한 목록에 등록할 수 있다. 답과 정답의 스키마는 속성을 받는 함수다. 객관식은 이 방식으로 실제 선택지 ID만 허용한다.

### createRegistry

- 입력과 전제 — 앱이 신뢰하는 플러그인 목록 전체를 한 번에 넘긴다.
- 정상 결과와 값의 부재 — 변경할 수 없는 레지스트리를 반환한다. `find`는 없는 타입과 지원하지 않는 버전을 구분한다.
- 상태 소유자와 불변식 — 타입과 버전의 조합이 유일하다.

기준 문서의 `registry.register()`는 채택하지 않는다. 생성할 때 전체 목록을 받으면 등록 도중의 상태와 별도의 고정 절차가 없어진다.

### validateLesson, openLearnerLesson

- 입력과 전제 — 저장소, 네트워크, 모델에서 온 `unknown`이다. 정의에 없는 속성은 거부한다.
- 정상 결과와 값의 부재 — `AuthorLesson` 또는 `LearnerLesson`이다. 두 클래스는 비공개 필드를 가져 검증하지 않은 객체나 서로를 대신 넘기면 컴파일되지 않는다.
- 상태 소유자와 불변식 — 결과는 깊게 고정한 복사본이다. 입력 객체를 나중에 바꿔도 영향을 받지 않는다. 검증할 때 찾은 컴포넌트를 결과에 담으므로 실행할 때 다른 레지스트리를 넘기는 실수가 없다.

검사 순서는 형식 버전 → 구조 → ID → 타입과 버전 → 속성 → 연결 → 변수 → 평가 → 초깃값 계산이다. 버전이나 구조가 틀리면 그 자리에서 멈춘다. 이후 단계는 문제를 모두 모으되, 앞선 문제 때문에 생기는 문제는 다시 알리지 않는다.

### createRuntime

- 입력과 전제 — `LearnerLesson`만 받는다. 제작자용 수업은 `toLearner()`를 거친다. 검증 단계에서 초깃값 계산까지 확인했으므로 생성은 실패하지 않는다.
- 정상 결과와 값의 부재 — `dispatch`는 `changed`와 새 snapshot을 반환한다. 예외를 던지지 않는다.
- 상태 소유자와 불변식 — 변수는 `LearningRuntime`만 바꾼다. 모든 변수는 범위와 간격을 지키고, 관찰값은 항상 같은 snapshot의 변수로 계산한 값이다.

`dispatch`는 명령 검사 → 다음 변수 → 다음 관찰값 → snapshot 교체 → 알림 순서로 처리한다. snapshot을 교체하기 전에 실패하면 아무것도 바뀌지 않는다. 상태가 같으면 `snapshot()`은 같은 참조를 반환한다. React의 `useSyncExternalStore`에 그대로 연결할 수 있다.

간격은 나머지 연산으로 검사하지 않는다. 1.2–5를 0.1 간격으로 나눈 39개 값을 `(값 - 1.2) % 0.1`로 검사하면 36개가 거부됐다. 최솟값부터의 단계 번호를 반올림해 값을 다시 만들고 12자리 유효숫자로 정리한 뒤, 입력과의 차이가 간격의 백만분의 1 이하인지 확인한다. 같은 39개가 모두 정확한 값으로 통과했다.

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

| 파일                     | 변경                                                | 이유                                                          |
| ------------------------ | --------------------------------------------------- | ------------------------------------------------------------- |
| `pnpm-workspace.yaml`    | `packages/*`와 Zod 버전 catalog 추가                | Zod 타입이 패키지 경계를 넘으므로 한 버전만 설치한다          |
| 루트 `package.json`      | `typecheck`에 패키지별 검사 추가, `build` 추가      | 기존 `pnpm check` 한 번으로 모두 검사한다                     |
| 패키지별 `tsconfig.json` | 루트 설정 상속, `lib`는 `es2022`, `types`는 빈 목록 | 루트 설정은 DOM을 허용해 엔진의 `document` 참조를 찾지 못한다 |
| `eslint.config.mjs`      | 패키지별 금지 참조와 비공개 경로 참조 규칙          | 의존 방향을 검사한다                                          |

Turborepo와 Changesets는 추가하지 않는다. `pnpm -r`이 의존 순서대로 빌드한다. 패키지는 모두 `private`이다.

## 구현 진입 전 검증 기록

| 검증 항목                  | 근거                                                                                                                                                                           |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 인수 조건과 검증 방법      | 통과. 01–20이 공개 진입점과 테스트에 연결됐다.                                                                                                                                 |
| GoF 패턴 결정              | 통과. Strategy와 Observer의 역할, 협력, 검증 시나리오를 적었다.                                                                                                                |
| 상태 소유권과 불변식       | 통과. 상태는 `LearningRuntime`에만 있고 snapshot 교체 전후의 실패를 구분했다.                                                                                                  |
| 입력·결과·실패 처리        | 통과. 실패마다 결과, 남는 상태, 처리 주체를 적었다.                                                                                                                            |
| 의존 방향과 외부 작업 대체 | 통과. 순환이 없고 외부 작업이 없다.                                                                                                                                            |
| 호출자 영향과 작업 경계    | 통과. 기존 호출자가 없고 패키지별 쓰기 경로가 다르다.                                                                                                                          |
| 계약 선언 검사             | **보류**. 저장소 밖 임시 폴더에서 루트의 엄격한 설정, `es2022` lib, TypeScript 5.9.3, Zod 4.6.7로 통과했다. 실제 소스가 아니므로 `pnpm typecheck`와 `pnpm lint` 대상은 아니다. |

임시 폴더에서 추가로 확인한 내용이다.

- 선언하지 않은 연결 읽기, 정답이 든 수업의 실행, 검증하지 않은 객체의 실행, 학생용 수업으로 채점하는 코드는 모두 컴파일 오류가 난다.
- `defineComponent`의 시험 구현은 타입 단언 없이 그래프의 4 → 9, 객관식의 정답·오답·잘못된 선택지를 처리했다. 이 구현은 저장소에 넣지 않았다.

- 미결정 사항과 해결 방법 — 계약을 막는 항목은 없다. 구현을 시작할 때 선언을 아래 경로로 옮기고 `pnpm typecheck`와 `pnpm lint`를 통과하면 **진입 가능**으로 바꾼다.

## 계약 선언 초안

선언을 소스로 옮기면 이 절을 삭제하고 소스에서만 관리한다.

### `packages/contract/src/component.ts`

```ts
import type { ZodType } from 'zod';

/** JSON으로 저장하고 전송할 수 있는 값. 함수, undefined, NaN, 무한대는 포함하지 않는다. */
export type JsonValue =
    string | number | boolean | null | readonly JsonValue[] | { readonly [key: string]: JsonValue };

/**
 * 성공 또는 실패를 나타내는 결과. 예상할 수 있는 실패는 예외 대신 이 타입으로 반환한다.
 * `ok`를 먼저 확인해야 `value`나 `error`를 읽을 수 있다.
 *
 * @typeParam T 성공했을 때의 값
 * @typeParam E 실패했을 때의 이유
 */
export type Result<T, E> =
    { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

/** 속성, 답, 정답을 스키마로 검사했을 때 발견한 문제 하나. */
export interface PropertyIssue {
    /** 검사한 값 안에서 문제가 있는 위치. 예: `['options', 0, 'id']` */
    readonly path: readonly (string | number)[];
    /** 사람이 읽을 수 있는 문제 설명 */
    readonly message: string;
}

/** 답 하나를 채점한 결과. */
export interface Grade {
    /** 정답이면 `correct`, 오답이면 `incorrect`. 부분 점수는 아직 없다. */
    readonly verdict: 'correct' | 'incorrect';
}

/**
 * 문제 컴포넌트가 답을 검사하고 채점하는 방법. 교과 개발자가 작성한다.
 *
 * @typeParam Props 컴포넌트 속성. 객관식이라면 질문과 선택지
 * @typeParam Answer 학생이 제출하는 답
 * @typeParam Key 채점 기준이 되는 정답
 */
export interface QuestionSpec<Props, Answer, Key> {
    /** 허용할 답의 스키마를 만든다. 속성을 받으므로 실제 선택지 ID만 허용할 수 있다. */
    readonly answer: (props: Props) => ZodType<Answer>;
    /** 허용할 정답의 스키마를 만든다. 없는 선택지를 정답으로 등록하는 실수를 막는다. */
    readonly key: (props: Props) => ZodType<Key>;
    /** 답을 정답과 비교해 판정한다. 같은 입력에는 항상 같은 결과를 반환해야 한다. */
    readonly grade: (props: Props, answer: Answer, key: Key) => Grade;
}

/**
 * 교과 개발자가 새 컴포넌트를 만들 때 작성하는 명세. `defineComponent`에 넘긴다.
 *
 * @typeParam Props 수업 JSON에 적는 컴포넌트 속성
 * @typeParam Binding 변수를 연결할 자리의 이름. 그래프라면 `'base'`
 * @typeParam Answer 학생이 제출하는 답. 문제가 아니면 쓰지 않는다.
 * @typeParam Key 채점 기준이 되는 정답. 문제가 아니면 쓰지 않는다.
 */
export interface ComponentSpec<Props, Binding extends string, Answer, Key> {
    /** 컴포넌트 종류를 구분하는 이름. 예: `math.functionGraph` */
    readonly type: string;
    /** 속성과 동작 계약의 버전. npm 패키지 버전과는 별개다. */
    readonly version: number;
    /** 컴포넌트의 용도. 이후 저작 AI가 컴포넌트를 고를 때 참고한다. */
    readonly description: string;
    /** 수업 JSON의 속성을 검사하는 스키마 */
    readonly props: ZodType<Props>;
    /** 변수를 연결해야 하는 자리의 이름 목록. 수업에서 모두 연결해야 한다. */
    readonly bindings: readonly Binding[];
    /**
     * 현재 변수로 관찰값을 계산한다. 예: 밑이 3이고 x가 2이면 9
     * 보여 줄 계산값이 없는 컴포넌트는 생략한다.
     * `read`는 연결한 변수의 현재 값을 읽으며 `bindings`에 선언한 이름만 받는다.
     */
    readonly derive?: (props: Props, read: (binding: Binding) => number) => JsonValue;
    /** 답을 받고 채점하는 방법. 문제가 아닌 컴포넌트는 생략한다. */
    readonly question?: QuestionSpec<Props, Answer, Key>;
}

/** 특정 문제의 속성과 정답이 이미 정해진 채점기. 정답을 알고 있으므로 서버에서만 사용한다. */
export interface Grader {
    /** 답의 형식을 검사한 뒤 채점한다. 형식이 틀리면 오답으로 세지 않고 문제 위치를 반환한다. */
    grade(answer: unknown): Result<Grade, readonly PropertyIssue[]>;
}

/** 속성 검사를 통과해 바로 계산하고 채점할 수 있는 컴포넌트. */
export interface ResolvedComponent {
    /** 관찰값을 계산한다. 계산 중 발생한 예외는 실패 결과로 반환한다. 관찰값이 없으면 생략된다. */
    readonly derive?: (read: (binding: string) => number) => Result<JsonValue, Error>;
    /** 정답을 검사하고 채점기를 만든다. 문제가 아닌 컴포넌트에서는 생략된다. */
    readonly createGrader?: (key: unknown) => Result<Grader, readonly PropertyIssue[]>;
}

/**
 * 레지스트리에 등록하는 컴포넌트 정의. 컴포넌트마다 다른 속성 타입을 감춰
 * 텍스트, 그래프, 객관식을 한 목록에서 다룰 수 있게 한다.
 */
export interface ComponentDefinition {
    /** 컴포넌트 종류를 구분하는 이름 */
    readonly type: string;
    /** 속성과 동작 계약의 버전. `type`과 함께 컴포넌트를 찾는 키가 된다. */
    readonly version: number;
    /** 컴포넌트의 용도 */
    readonly description: string;
    /** 변수를 연결해야 하는 자리의 이름 목록 */
    readonly bindings: readonly string[];
    /** 수업 JSON에서 읽은 속성을 검사하고, 통과하면 실행할 수 있는 컴포넌트를 반환한다. */
    resolve(props: unknown): Result<ResolvedComponent, readonly PropertyIssue[]>;
}

/**
 * 교과 개발자의 명세를 등록할 수 있는 정의로 바꾼다.
 * `unknown`으로 들어온 속성, 답, 정답을 검사한 뒤에만 개발자가 작성한 함수를 호출한다.
 *
 * @param spec 컴포넌트의 속성, 변수 연결, 계산, 채점 방법
 * @returns `LearningPlugin.components`에 넣을 컴포넌트 정의
 */
export declare function defineComponent<
    Props,
    Binding extends string = never,
    Answer = never,
    Key = never,
>(spec: ComponentSpec<Props, Binding, Answer, Key>): ComponentDefinition;
```

### `packages/contract/src/registry.ts`

```ts
import type { ComponentDefinition } from './component.js';

/** 현재 엔진이 지원하는 플러그인 계약의 버전. 플러그인과 엔진의 약속이 바뀌면 올린다. */
export declare const CONTRACT_VERSION: 1;

/** 함께 배포하는 컴포넌트 묶음. 기본 플러그인과 수학 플러그인이 각각 하나다. */
export interface LearningPlugin {
    /** 플러그인을 구분하는 이름. 한 레지스트리에 같은 ID를 두 번 등록할 수 없다. */
    readonly id: string;
    /** 플러그인이 따르는 계약 버전. `CONTRACT_VERSION`과 다르면 등록을 거부한다. */
    readonly contractVersion: number;
    /** 플러그인이 제공하는 컴포넌트 정의 */
    readonly components: readonly ComponentDefinition[];
}

/**
 * 컴포넌트를 찾은 결과. 종류를 모르는 경우와 버전만 맞지 않는 경우를 구분해
 * 플러그인이 빠졌는지, 버전을 바꿔야 하는지 알 수 있다.
 */
export type ComponentLookup =
    /** 타입과 버전이 모두 일치한다. */
    | { readonly status: 'found'; readonly definition: ComponentDefinition }
    /** 등록되지 않은 타입이다. */
    | { readonly status: 'unknownType' }
    /** 타입은 있지만 요청한 버전이 없다. `supported`는 등록된 버전 목록이다. */
    | { readonly status: 'unsupportedVersion'; readonly supported: readonly number[] };

/** 등록한 컴포넌트를 조회하는 목록. 만든 뒤에는 바꿀 수 없다. */
export interface ComponentRegistry {
    /** 타입과 버전으로 컴포넌트를 찾는다. */
    find(type: string, version: number): ComponentLookup;
    /** 등록한 모든 컴포넌트를 반환한다. */
    list(): readonly ComponentDefinition[];
}

/** 플러그인을 등록할 때 발견한 충돌 하나. */
export interface RegistrationIssue {
    /**
     * 충돌 종류
     * - `duplicatePlugin` 같은 플러그인 ID가 이미 있다.
     * - `duplicateComponent` 타입과 버전이 같은 컴포넌트가 이미 있다.
     * - `unsupportedContractVersion` 지원하지 않는 계약 버전이다.
     */
    readonly code: 'duplicatePlugin' | 'duplicateComponent' | 'unsupportedContractVersion';
    /** 문제가 발생한 플러그인의 ID */
    readonly pluginId: string;
    /** 개발자가 읽을 수 있는 문제 설명 */
    readonly message: string;
}

/** 플러그인 등록에 실패했을 때 던지는 예외. 앱을 조립하는 코드의 오류이므로 시작을 중단한다. */
export declare class PluginRegistrationError extends Error {
    /** 발견한 모든 충돌 */
    readonly issues: readonly RegistrationIssue[];
    /** @param issues 등록하면서 발견한 충돌 목록 */
    constructor(issues: readonly RegistrationIssue[]);
}

/**
 * 플러그인 목록을 검사해 레지스트리를 만든다.
 *
 * @param plugins 앱이 사용할 플러그인 전체. 나중에 추가할 수 없다.
 * @throws PluginRegistrationError 충돌이 하나라도 있을 때
 */
export declare function createRegistry(plugins: readonly LearningPlugin[]): ComponentRegistry;
```

### `packages/contract/src/lesson.ts`

```ts
import type { Grader, JsonValue, ResolvedComponent, Result } from './component.js';
import type { ComponentRegistry } from './registry.js';

/** 학생이 바꿀 수 있는 숫자 변수의 정의. 예: 지수함수의 밑 */
export interface NumberVariable {
    /** 수업 안에서 변수를 구분하는 ID */
    readonly id: string;
    /** 변수 종류. 현재는 숫자만 지원한다. */
    readonly type: 'number';
    /** 실행을 시작하거나 초기화했을 때의 값 */
    readonly initial: number;
    /** 허용하는 가장 작은 값. 이 값도 포함한다. */
    readonly min: number;
    /** 허용하는 가장 큰 값. 이 값도 포함한다. */
    readonly max: number;
    /** 값의 간격. `min`부터 이 간격만큼 떨어진 값만 허용한다. */
    readonly step: number;
}

/** 수업에 배치한 컴포넌트 하나. */
export interface ComponentNode {
    /** 수업 안에서 컴포넌트를 구분하는 ID. 부분 수정을 해도 유지한다. */
    readonly id: string;
    /** 사용할 컴포넌트의 종류. 레지스트리에 등록되어 있어야 한다. */
    readonly type: string;
    /** 사용할 컴포넌트 계약의 버전 */
    readonly version: number;
    /** 컴포넌트에 전달할 속성. 학생에게 공개되므로 정답을 넣지 않는다. */
    readonly props: Readonly<Record<string, JsonValue>>;
    /** 연결할 자리의 이름과 변수 ID의 짝. 예: `{ base: 'base' }` */
    readonly bindings: Readonly<Record<string, string>>;
}

/** 문제 하나의 정답과 지도 자료. 학생에게 보내지 않는다. */
export interface AssessmentItem {
    /** 채점할 문제 컴포넌트의 ID */
    readonly componentId: string;
    /** 정답. 형식은 문제 컴포넌트의 `QuestionSpec.key`가 정한다. */
    readonly key: JsonValue;
    /** 순서대로 공개할 힌트. 없으면 빈 배열이다. */
    readonly hints: readonly string[];
    /** 정답에 대한 해설 */
    readonly explanation: string;
}

/** 학생에게 보내도 되는 수업 내용. 정답, 힌트, 해설, 튜터 정책이 없다. */
export interface LearnerLessonDefinition {
    /** 수업 문서 형식의 버전 */
    readonly schemaVersion: 2;
    /** 수업을 구분하는 ID */
    readonly id: string;
    /** 학생에게 보이는 수업 제목 */
    readonly title: string;
    /** 수업에서 배우는 목표 */
    readonly objective: string;
    /** 수업에서 사용하는 변수 */
    readonly variables: readonly NumberVariable[];
    /** 화면에 보여 줄 순서대로 나열한 컴포넌트 */
    readonly components: readonly ComponentNode[];
}

/** 제작자와 서버만 다루는 수업 원본. 학생용 내용에 정답과 튜터 정책을 더한다. */
export interface AuthorLessonDefinition extends LearnerLessonDefinition {
    /** 문제별 평가 정보. 모든 문제 컴포넌트에 하나씩 있어야 한다. */
    readonly assessment: readonly AssessmentItem[];
    /**
     * 튜터가 학생을 지도하는 방식
     * - `strategy` 지도 전략. `socratic`은 질문으로 스스로 답을 찾게 한다.
     * - `allowDirectAnswer` 튜터가 정답을 바로 알려 줘도 되는지 여부
     */
    readonly tutorPolicy: { readonly strategy: 'socratic'; readonly allowDirectAnswer: boolean };
}

/** 수업 검증에서 발견할 수 있는 문제의 종류. */
export type LessonIssueCode =
    /** 문서 구조나 값의 형식이 틀렸거나 정의에 없는 속성이 있다. */
    | 'malformed'
    /** 지원하지 않는 수업 문서 형식이다. */
    | 'unsupportedSchemaVersion'
    /** 같은 ID를 두 번 사용했거나 한 문제에 평가 정보가 두 개 있다. */
    | 'duplicateId'
    /** 등록되지 않은 컴포넌트 종류다. */
    | 'unknownComponentType'
    /** 컴포넌트 종류는 있지만 해당 버전을 지원하지 않는다. */
    | 'unsupportedComponentVersion'
    /** 컴포넌트 속성이 스키마와 맞지 않는다. */
    | 'invalidProps'
    /** 컴포넌트에 필요한 변수 연결이 없다. */
    | 'missingBinding'
    /** 컴포넌트가 선언하지 않은 자리에 변수를 연결했다. */
    | 'unknownBinding'
    /** 수업에 없는 변수를 연결했다. */
    | 'unknownVariable'
    /** 변수의 범위, 간격 또는 초깃값이 규칙에 맞지 않는다. */
    | 'invalidVariable'
    /** 문제 컴포넌트에 평가 정보가 없다. */
    | 'missingAssessment'
    /** 문제가 아니거나 없는 컴포넌트에 평가 정보가 있다. */
    | 'unexpectedAssessment'
    /** 정답이 문제와 맞지 않는다. 예: 없는 선택지를 정답으로 지정 */
    | 'invalidAssessmentKey'
    /** 초깃값으로 관찰값을 계산하지 못했다. */
    | 'derivationFailed';

/** 수업 검증에서 발견한 문제 하나. */
export interface LessonIssue {
    /** 프로그램이 구분할 수 있는 문제 종류 */
    readonly code: LessonIssueCode;
    /** 수업 문서 안의 위치. 예: `['components', 0, 'type']` */
    readonly path: readonly (string | number)[];
    /** 교사나 개발자에게 보여 줄 문제 설명 */
    readonly message: string;
}

/** 수업에 적힌 컴포넌트와 검증하면서 준비한 실행 기능의 짝. */
export interface LessonComponent {
    /** 수업 문서에 적힌 원래 내용 */
    readonly node: ComponentNode;
    /** 속성 검사를 마쳐 계산할 수 있는 컴포넌트 */
    readonly resolved: ResolvedComponent;
}

/**
 * 검증을 마친 학생용 수업. `createRuntime`은 이 타입만 받는다.
 * 검증 함수만 만들 수 있다. 비공개 필드가 구조가 같은 객체의 대입을 막는다.
 */
export declare class LearnerLesson {
    /** 다른 객체를 이 타입으로 사용할 수 없게 하는 표시. 값으로 사용하지 않는다. */
    #validated: true;
    /** 외부에서 `new`로 만들 수 없다. `openLearnerLesson`이나 `toLearner`를 사용한다. */
    private constructor();
    /** JSON으로 바꿔 학생 브라우저에 보낼 수 있는 수업 내용 */
    readonly definition: LearnerLessonDefinition;
    /** 실행에 사용할 컴포넌트. 수업 문서와 순서가 같다. */
    readonly components: readonly LessonComponent[];
}

/**
 * 검증을 마친 제작자용 수업. 정답이 들어 있으므로 서버와 제작 검증에서만 사용한다.
 * `LearnerLesson`과 마찬가지로 검증 함수만 만들 수 있다.
 */
export declare class AuthorLesson {
    /** 다른 객체를 이 타입으로 사용할 수 없게 하는 표시. 값으로 사용하지 않는다. */
    #validated: true;
    /** 외부에서 `new`로 만들 수 없다. `validateLesson`을 사용한다. */
    private constructor();
    /** 정답과 튜터 정책이 포함된 수업 원본 */
    readonly definition: AuthorLessonDefinition;
    /** 정답, 힌트, 해설, 튜터 정책을 제거한 학생용 수업을 반환한다. */
    toLearner(): LearnerLesson;
    /** 문제의 채점기를 찾는다. 문제가 아니거나 없는 컴포넌트이면 undefined를 반환한다. */
    findGrader(componentId: string): Grader | undefined;
}

/**
 * 저장소나 모델에서 받은 수업 원본을 검증한다. 정답까지 검사하므로 서버에서 사용한다.
 *
 * @param registry 수업에서 사용할 수 있는 컴포넌트 목록
 * @param input 아직 신뢰할 수 없는 수업 데이터
 * @returns 검증한 제작자용 수업 또는 발견한 문제 목록
 */
export declare function validateLesson(
    registry: ComponentRegistry,
    input: unknown
): Result<AuthorLesson, readonly LessonIssue[]>;

/**
 * 서버에서 받은 학생용 수업을 검증한다. 학생 브라우저에서 사용한다.
 * 평가 정보가 들어 있으면 정답이 노출된 것이므로 거부한다.
 *
 * @param registry 학생 앱에 등록한 컴포넌트 목록
 * @param input 아직 신뢰할 수 없는 학생용 수업 데이터
 * @returns 실행할 수 있는 학생용 수업 또는 발견한 문제 목록
 */
export declare function openLearnerLesson(
    registry: ComponentRegistry,
    input: unknown
): Result<LearnerLesson, readonly LessonIssue[]>;

/**
 * 변수 값을 거부한 이유
 * - `notFinite` NaN이나 무한대다.
 * - `outOfRange` 최솟값보다 작거나 최댓값보다 크다.
 * - `offStep` 범위 안에 있지만 간격에 맞지 않는다.
 */
export type VariableRejection = 'notFinite' | 'outOfRange' | 'offStep';

/**
 * 값이 변수의 범위와 간격에 맞는지 검사한다.
 * 허용 값이면 부동소수점 오차를 없앤 값을 반환한다.
 *
 * @param variable 범위와 간격을 가진 변수 정의
 * @param value 바꾸려는 값
 */
export declare function normalizeVariable(
    variable: NumberVariable,
    value: number
): Result<number, VariableRejection>;
```

### `packages/runtime/src/runtime.ts, grading.ts`

```ts
import type {
    AuthorLesson,
    Grade,
    JsonValue,
    LearnerLesson,
    PropertyIssue,
    Result,
    VariableRejection,
} from '@learning/contract';

/** 실행 중인 수업에 요청할 수 있는 변경. 학생의 조작과 튜터의 제안이 같은 명령을 사용한다. */
export type RuntimeCommand =
    /** 변수 하나를 바꾼다. `variableId`는 바꿀 변수, `value`는 새 값이다. */
    | { readonly type: 'setVariable'; readonly variableId: string; readonly value: number }
    /** 모든 변수를 초깃값으로 되돌린다. */
    | { readonly type: 'reset' };

/** 특정 시점의 실행 상태. 읽기 전용이며 이후 변경에도 내용이 바뀌지 않는다. */
export interface RuntimeSnapshot {
    /** 상태가 바뀔 때마다 1씩 커지는 번호. 수업 리비전이나 패키지 버전과는 다르다. */
    readonly version: number;
    /** 변수 ID별 현재 값. 예: `{ base: 3 }` */
    readonly variables: Readonly<Record<string, number>>;
    /** 컴포넌트 ID별 관찰값. 관찰값을 계산하지 않는 컴포넌트는 포함하지 않는다. */
    readonly observations: Readonly<Record<string, JsonValue>>;
}

/** 명령을 거부한 이유. 어떤 이유로 거부해도 상태는 바뀌지 않는다. */
export type CommandRejection =
    /** 변수가 없거나 허용하지 않는 값이다. `variableId`는 요청한 변수의 ID다. */
    | { readonly code: 'unknownVariable' | VariableRejection; readonly variableId: string }
    /** 관찰값 계산에 실패했다. `componentId`는 실패한 컴포넌트, `cause`는 원래 오류다. */
    | { readonly code: 'derivationFailed'; readonly componentId: string; readonly cause: Error }
    /** 구독자에게 변경을 알리는 중이라 새 명령을 받을 수 없다. */
    | { readonly code: 'busy' }
    /** 이미 종료한 실행이다. */
    | { readonly code: 'disposed' };

/** 명령을 처리한 결과. */
export interface CommandOutcome {
    /** 상태가 실제로 바뀌었는지 여부. 현재 값과 같은 값을 요청하면 false다. */
    readonly changed: boolean;
    /** 명령을 처리한 뒤의 상태 */
    readonly snapshot: RuntimeSnapshot;
}

/** 실행 중인 수업 하나. 변수 상태를 소유하며 학생이나 Preview마다 따로 만든다. */
export interface LearningRuntime {
    /** 현재 상태를 읽는다. 상태가 바뀌기 전까지 같은 참조를 반환한다. */
    snapshot(): RuntimeSnapshot;
    /** 변경을 요청한다. 전부 반영하거나 전부 취소하며 예외를 던지지 않는다. */
    dispatch(command: RuntimeCommand): Result<CommandOutcome, CommandRejection>;
    /**
     * 상태가 바뀔 때마다 호출할 함수를 등록한다. 새 상태는 `snapshot()`으로 읽는다.
     * 반환한 함수를 호출하면 구독을 해제한다.
     */
    subscribe(listener: () => void): () => void;
    /** 실행을 종료하고 모든 구독을 해제한다. 마지막 상태는 계속 읽을 수 있다. */
    dispose(): void;
}

/** 실행을 만들 때 앱이 정하는 동작. */
export interface RuntimeOptions {
    /** 구독자가 던진 오류를 받는다. 상태 변경은 취소되지 않으므로 여기서 기록한다. */
    readonly onListenerError: (error: unknown) => void;
}

/**
 * 학생용 수업을 초깃값으로 실행한다. 호출할 때마다 독립된 상태를 만든다.
 *
 * @param lesson 검증을 마친 학생용 수업
 * @param options 구독자 오류를 처리하는 방법
 */
export declare function createRuntime(
    lesson: LearnerLesson,
    options: RuntimeOptions
): LearningRuntime;

/** 채점하지 못한 이유. 오답과는 다르며 제출 횟수로 세지 않는다. */
export type GradingRejection =
    /** 문제가 아니거나 수업에 없는 컴포넌트다. */
    | { readonly code: 'unknownQuestion' }
    /** 답의 형식이 틀렸거나 없는 선택지다. `issues`는 문제가 있는 위치와 설명이다. */
    | { readonly code: 'invalidAnswer'; readonly issues: readonly PropertyIssue[] };

/**
 * 학생의 답을 채점한다. 정답이 필요하므로 서버와 제작 검증에서만 호출한다.
 *
 * @param lesson 정답이 포함된 제작자용 수업
 * @param componentId 답을 제출한 문제의 컴포넌트 ID
 * @param answer 아직 검사하지 않은 학생의 답
 * @returns 정답 여부 또는 채점하지 못한 이유
 */
export declare function gradeAnswer(
    lesson: AuthorLesson,
    componentId: string,
    answer: unknown
): Result<Grade, GradingRejection>;
```
