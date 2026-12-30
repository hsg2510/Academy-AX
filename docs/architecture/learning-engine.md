# 학습 엔진의 타입 관계와 호출 흐름

[인터페이스 설계](../designs/learning-engine.md)에 선언한 타입이 실제 상황에서 어떻게 만들어지고 이어지는지 설명한다. 지켜야 할 동작은 [기능 명세](../specs/learning-engine.md)에 있다.

예제에서 `report`는 앱이 제공하는 기록 함수다. 실제로 실행되는 예는 `tests/learning/`에 있다.

## 1. 전체 흐름

지수함수 수업 하나가 학생에게 도달하기까지 네 사람이나 프로그램이 차례로 관여한다.

```mermaid
flowchart TD
  subgraph Dev["① 교과 개발자"]
    Spec["ComponentSpec"] -->|defineComponent| Def["ComponentDefinition"]
    Def -->|묶기| Plugin["LearningPlugin"]
  end
  subgraph Boot["② 앱 시작"]
    Plugin -->|createRegistry| Reg["ComponentRegistry"]
  end
  subgraph Server["③ 서버"]
    Raw["수업 JSON"] -->|validateLesson| Author["AuthorLesson<br/>정답 있음"]
    Author -->|gradeAnswer| Grade["Grade"]
  end
  subgraph Browser["④ 학생 브라우저"]
    Learner["LearnerLesson<br/>정답 없음"] -->|createRuntime| RT["LearningRuntime"]
    RT -->|snapshot| Snap["RuntimeSnapshot"]
  end
  Reg -.->|컴포넌트 조회| Author
  Reg -.->|컴포넌트 조회| Learner
  Author -->|"toLearner → JSON → openLearnerLesson"| Learner
```

실선은 앞의 값으로 뒤의 값을 만든다는 뜻이고, 점선은 만드는 도중에 참고한다는 뜻이다. 레지스트리는 서버와 브라우저에 각각 하나씩 만든다.

| 하려는 일              | 호출하는 함수                                     | 넣는 것            | 받는 것               | 설명                                          |
| ---------------------- | ------------------------------------------------- | ------------------ | --------------------- | --------------------------------------------- |
| 새 문제 유형 만들기    | `defineComponent`                                 | `ComponentSpec`    | `ComponentDefinition` | [UC-1](#uc-1-교과-개발자가-컴포넌트를-만든다) |
| 사용할 컴포넌트 등록   | `createRegistry`                                  | `LearningPlugin[]` | `ComponentRegistry`   | [UC-2](#uc-2-앱이-플러그인을-등록한다)        |
| 수업 원본 검증         | `validateLesson`                                  | 레지스트리, JSON   | `AuthorLesson`        | [UC-3](#uc-3-서버가-수업을-검증한다)          |
| 학생에게 전달하고 실행 | `toLearner`, `openLearnerLesson`, `createRuntime` | `AuthorLesson`     | `LearningRuntime`     | [UC-4](#uc-4-학생이-수업을-연다)              |
| 그래프 조작            | `dispatch`                                        | `RuntimeCommand`   | `CommandOutcome`      | [UC-5](#uc-5-학생이-밑을-3으로-바꾼다)        |
| 답 채점                | `gradeAnswer`                                     | `AuthorLesson`, 답 | `Grade`               | [UC-6](#uc-6-서버가-답을-채점한다)            |

## 2. 먼저 알아 둘 관계

### 컴포넌트는 정보가 채워지며 네 단계로 바뀐다

이름이 비슷한 네 타입은 같은 컴포넌트의 서로 다른 단계다. 객관식 `q1`을 예로 들면 다음과 같다.

```mermaid
flowchart TD
  A["ComponentSpec<br/>객관식을 다루는 방법"] -->|defineComponent| B["ComponentDefinition<br/>등록할 수 있는 객관식"]
  B -->|"resolve(q1의 속성)"| C["ResolvedComponent<br/>q1의 질문과 선택지가 정해짐"]
  C -->|"createGrader(q1의 정답)"| D["Grader<br/>정답까지 정해짐"]
  D -->|"grade(학생의 답)"| E["Grade<br/>정답 여부"]
```

| 타입                  | 이미 아는 것       | 아직 모르는 것        | 만드는 시점      |
| --------------------- | ------------------ | --------------------- | ---------------- |
| `ComponentSpec`       | 객관식의 규칙      | 질문, 정답, 학생의 답 | 개발할 때        |
| `ComponentDefinition` | 객관식의 규칙      | 질문, 정답, 학생의 답 | 개발할 때        |
| `ResolvedComponent`   | 규칙, 질문, 선택지 | 정답, 학생의 답       | 수업을 검증할 때 |
| `Grader`              | 규칙, 질문, 정답   | 학생의 답             | 수업을 검증할 때 |

`ComponentSpec`과 `ComponentDefinition`은 아는 내용이 같지만 쓰는 사람이 다르다. 전자는 개발자가 `Props`, `Answer` 같은 구체적인 타입으로 작성한다. 후자는 그 타입을 감춰 객관식과 그래프를 한 목록에 담을 수 있다.

### 수업은 정답이 있는 것과 없는 것으로 나뉜다

| 구분             | 제작자용                 | 학생용                    |
| ---------------- | ------------------------ | ------------------------- |
| JSON 내용        | `AuthorLessonDefinition` | `LearnerLessonDefinition` |
| 검증을 마친 객체 | `AuthorLesson`           | `LearnerLesson`           |
| 정답             | 있음                     | 없음                      |
| 있는 곳          | 서버                     | 서버와 학생 브라우저      |
| 할 수 있는 일    | 채점, 학생용으로 변환    | 실행                      |

`Definition`이 붙은 타입은 저장하고 전송할 데이터다. 붙지 않은 타입은 검증했다는 사실이 보장된 객체이며 `definition` 속성에 데이터를 담고 있다. `AuthorLessonDefinition`은 `LearnerLessonDefinition`을 확장해 `assessment`와 `tutorPolicy`를 더한다.

### 수업 JSON 안의 ID가 타입을 연결한다

```mermaid
flowchart LR
  Node["ComponentNode<br/>id: plot"] -->|"type + version"| Def["ComponentDefinition<br/>math.functionGraph, 1"]
  Node -->|"bindings.base = 'base'"| Var["NumberVariable<br/>id: base"]
  Item["AssessmentItem<br/>componentId: q1"] -->|componentId| Q["ComponentNode<br/>id: q1"]
  Snap["RuntimeSnapshot"] -->|"variables.base"| Var
  Snap -->|"observations.plot"| Node
```

`bindings: { base: 'base' }`에서 앞의 `base`는 그래프가 정한 자리 이름이고 뒤의 `base`는 수업의 변수 ID다. 변수 이름이 `growth`라면 `{ base: 'growth' }`가 된다.

## 3. 유스케이스

### UC-1 교과 개발자가 컴포넌트를 만든다

**상황** — 수학 교과 개발자가 지수함수 그래프를, 기본 플러그인 개발자가 객관식을 만든다.

```mermaid
flowchart TD
  Graph["그래프 ComponentSpec"] --> P1["props<br/>함수 종류, 관찰할 x"]
  Graph --> B1["bindings<br/>base"]
  Graph --> D1["derive<br/>관찰값 계산"]
  Choice["객관식 ComponentSpec"] --> P2["props<br/>질문, 선택지"]
  Choice --> Q["question: QuestionSpec"]
  Q --> A["answer<br/>답의 형식"]
  Q --> K["key<br/>정답의 형식"]
  Q --> G["grade<br/>비교 방법"]
  Q --> E["example<br/>저작 AI에 보낼 예시"]
```

그래프는 계산만 하므로 `question`이 없고, 객관식은 채점만 하므로 `derive`가 없다. 두 기능이 모두 필요하면 함께 적는다.

그림과 아래 코드는 함수 하나를 그리는 버전 1이다. 여러 함수를 함께 그리는 버전 2는 함수 목록에 따라 연결할 자리가 달라지므로 `bindings`에 목록 대신 `(props) => 이름 목록` 함수를 적는다. [변경 설계](../designs/function-graph.md)에 형식이 있다.

```ts
import { z } from 'zod';
import { CONTRACT_VERSION, defineComponent } from '@learning/contract';
import type { LearningPlugin } from '@learning/contract';

const functionGraph = defineComponent({
    type: 'math.functionGraph',
    version: 1,
    description: '변수에 따라 달라지는 함수의 그래프',
    props: z.strictObject({ family: z.literal('exponential'), probes: z.array(z.number()) }),
    bindings: ['base'],
    // read('base')는 이 자리에 연결된 변수의 현재 값을 읽는다.
    derive: ({ probes }, read) => ({
        points: probes.map((x) => ({ x, y: read('base') ** x })),
    }),
});

const multipleChoice = defineComponent({
    type: 'basic.multipleChoice',
    version: 1,
    description: '보기 중 하나를 고르는 문제',
    props: z.strictObject({
        question: z.string(),
        options: z.array(z.strictObject({ id: z.string(), text: z.string() })).min(2),
    }),
    bindings: [],
    question: {
        answer: ({ options }) => z.strictObject({ optionId: z.enum(options.map(({ id }) => id)) }),
        key: ({ options }) =>
            z.strictObject({ correctOptionId: z.enum(options.map(({ id }) => id)) }),
        grade: (_props, answer, key) => ({
            verdict: answer.optionId === key.correctOptionId ? 'correct' : 'incorrect',
        }),
        // 저작 AI에 정답의 형식을 알려 주는 예시다.
        example: {
            props: {
                question: '한 변이 2인 정사각형의 넓이는?',
                options: [
                    { id: 'two', text: '2' },
                    { id: 'four', text: '4' },
                ],
            },
            key: { correctOptionId: 'four' },
        },
    },
});

export const mathPlugin: LearningPlugin = {
    id: 'math',
    contractVersion: CONTRACT_VERSION,
    components: [functionGraph],
};
export const basicPlugin: LearningPlugin = {
    id: 'basic',
    contractVersion: CONTRACT_VERSION,
    components: [multipleChoice],
};
```

여기 적은 함수는 이 시점에 실행되지 않는다. `derive`는 UC-3, UC-4, UC-5에서, `grade`는 UC-6에서 엔진이 호출한다.

예제에서는 짧게 보이려고 슬라이더와 텍스트를 생략했다. 이어지는 UC에서는 네 컴포넌트가 모두 등록됐다고 가정한다.

### UC-2 앱이 플러그인을 등록한다

**상황** — 서버와 학생 앱이 시작하면서 사용할 플러그인을 고른다.

```mermaid
sequenceDiagram
  participant App as 앱 시작 코드
  participant C as createRegistry
  App->>C: LearningPlugin 목록
  C->>C: 플러그인 ID, 계약 버전, 컴포넌트 중복 검사
  alt 충돌 없음
    C-->>App: ComponentRegistry
  else 충돌 있음
    C--xApp: PluginRegistrationError 예외
  end
```

```ts
import { createRegistry } from '@learning/contract';

export const registry = createRegistry([basicPlugin, mathPlugin]);
```

앱이 레지스트리에서 직접 컴포넌트를 찾을 일은 거의 없다. 검증 함수에 넘기면 그 안에서 `lookup`을 호출한다.

### UC-3 서버가 수업을 검증한다

**상황** — 서버가 저장소나 모델에서 받은 JSON이 실행 가능한 수업인지 확인한다. 예시 수업에는 변수 `base`와 컴포넌트 `plot`, `control`, `q1`이 있다.

```mermaid
sequenceDiagram
  participant S as 서버
  participant V as validateLesson
  participant R as ComponentRegistry
  participant D as ComponentDefinition
  participant C as ResolvedComponent
  S->>V: registry, 수업 JSON
  V->>V: 형식 버전, 구조, ID 검사
  loop 컴포넌트마다
    V->>R: lookup(type, version)
    R-->>V: ComponentLookup
    V->>D: resolve(props)
    D-->>V: ResolvedComponent
    V->>V: bindings가 가리키는 변수 확인
  end
  V->>V: normalizeVariable로 초깃값과 최댓값 검사
  V->>C: q1의 createGrader(key)
  C-->>V: Grader
  V->>C: plot의 derive(초깃값 읽기)
  C-->>V: 관찰값
  alt 문제 없음
    V-->>S: AuthorLesson
  else 문제 발견
    V-->>S: LessonIssue 목록
  end
```

찾은 `ResolvedComponent`와 `Grader`는 버리지 않고 `AuthorLesson` 안에 보관한다. 그래서 UC-4 이후에는 같은 수업을 실행하면서 레지스트리를 다시 조회하지 않는다.

```ts
import { validateLesson } from '@learning/contract';
import type { AuthorLesson } from '@learning/contract';

export function loadLesson(json: unknown): AuthorLesson | undefined {
    const result = validateLesson(registry, json);
    if (result.ok) return result.value;

    for (const issue of result.error) {
        // 예: components.0.type  unknownComponentType
        report(`${issue.path.join('.')}  ${issue.code}  ${issue.message}`);
    }
    return undefined;
}
```

### UC-4 학생이 수업을 연다

**상황** — 서버가 정답을 제거한 수업을 보내고 학생 브라우저가 실행한다.

```mermaid
sequenceDiagram
  participant S as 서버
  participant A as AuthorLesson
  participant B as 학생 브라우저
  participant O as openLearnerLesson
  participant R as createRuntime
  S->>A: toLearner()
  A-->>S: LearnerLesson
  S->>B: definition을 JSON으로 전송
  B->>O: 브라우저의 registry, JSON
  O->>O: 정답이 없는지 확인하고 UC-3처럼 컴포넌트 준비
  O-->>B: LearnerLesson
  B->>R: LearnerLesson, RuntimeOptions
  R->>R: 초깃값으로 derive 호출
  R-->>B: LearningRuntime
  B->>R: snapshot()
  R-->>B: base = 2, plot = 0.5와 4
```

`LearnerLesson`에는 함수가 들어 있어 그대로 전송할 수 없다. 데이터인 `definition`만 보내고 브라우저에서 다시 검증한다. 서버 안에서 실행할 때는 전송이 없으므로 `toLearner()`의 결과를 바로 `createRuntime`에 넘긴다.

```ts
import { openLearnerLesson } from '@learning/contract';
import { createRuntime } from '@learning/runtime';
import type { LearningRuntime } from '@learning/runtime';

// 서버
export function toResponse(lesson: AuthorLesson): string {
    return JSON.stringify(lesson.toLearner().definition);
}

// 학생 브라우저
export function startLesson(json: unknown): LearningRuntime | undefined {
    const opened = openLearnerLesson(registry, json);
    if (!opened.ok) return undefined;
    return createRuntime(opened.value, {
        onListenerError: (error) => {
            report(String(error));
        },
    });
}
```

### UC-5 학생이 밑을 3으로 바꾼다

**상황** — 학생이 슬라이더를 움직인다. 튜터가 변수를 바꿀 때도 같은 경로를 사용한다.

```mermaid
sequenceDiagram
  participant UI as 화면
  participant R as LearningRuntime
  participant N as normalizeVariable
  participant P as plot의 ResolvedComponent
  UI->>R: subscribe(다시 그리기)
  UI->>R: dispatch(setVariable, base, 3)
  R->>N: base의 정의, 3
  N-->>R: 3
  R->>P: derive(read)
  P->>R: read('base')
  R-->>P: 3
  P-->>R: x=-1은 1/3, x=2는 9
  R->>R: 새 RuntimeSnapshot으로 교체
  R->>UI: 구독 함수 호출
  UI->>R: snapshot()
  R-->>UI: 새 RuntimeSnapshot
  R-->>UI: CommandOutcome, changed = true
```

`plot`은 수업의 변수를 직접 알지 못한다. `read('base')`를 호출하면 Runtime이 `bindings`에서 변수 ID를 찾아 값을 돌려준다. 값 검사나 계산이 실패하면 snapshot을 교체하지 않으므로 이전 상태가 그대로 남는다.

```ts
export function connectSlider(runtime: LearningRuntime, redraw: () => void): () => void {
    const unsubscribe = runtime.subscribe(redraw);

    const result = runtime.dispatch({ type: 'setVariable', variableId: 'base', value: 3 });
    if (result.ok) {
        // 성공한 뒤의 값: variables.base는 3, observations.plot에는 9가 들어 있다.
        report(JSON.stringify(result.value.snapshot));
    } else {
        // 예: 범위를 벗어나면 outOfRange
        report(result.error.code);
    }
    return unsubscribe;
}
```

### UC-6 서버가 답을 채점한다

**상황** — 학생이 `q1`에서 ‘감소한다’를 골랐다. 브라우저에는 정답이 없으므로 서버가 채점한다.

```mermaid
sequenceDiagram
  participant B as 학생 브라우저
  participant S as 서버
  participant G as gradeAnswer
  participant A as AuthorLesson
  participant K as Grader
  participant Q as QuestionSpec
  B->>S: 컴포넌트 ID q1, 답 down
  S->>G: AuthorLesson, q1, 답
  G->>A: findGrader(q1)
  A-->>G: Grader
  G->>K: grade(답)
  K->>Q: answer(props)로 답의 형식 검사
  K->>Q: grade(props, answer, key)
  Q-->>K: incorrect
  K-->>G: Grade
  G-->>S: Grade
  S-->>B: 판정
```

채점은 `LearningRuntime`을 거치지 않는다. 현재 그래프 상태와 관계없이 정답과 답만 비교한다.

```ts
import { gradeAnswer } from '@learning/runtime';

export function handleSubmit(lesson: AuthorLesson, componentId: string, answer: unknown): string {
    const result = gradeAnswer(lesson, componentId, answer);
    if (result.ok) return result.value.verdict;

    switch (result.error.code) {
        case 'unknownQuestion':
            return '없는 문제입니다.';
        case 'invalidAnswer':
            return '선택지를 다시 확인해 주세요.';
    }
}
```

## 4. 실패는 어느 타입으로 돌아오는가

아래 단계의 실패는 위로 올라가며 호출자에게 필요한 위치 정보를 더한 타입으로 바뀐다.

```mermaid
flowchart LR
  PI["PropertyIssue<br/>속성 안의 위치"] -->|"수업 안의 위치로 변환"| LI["LessonIssue"]
  PI -->|"답 검사 실패"| GR["GradingRejection<br/>invalidAnswer"]
  LK["ComponentLookup<br/>찾지 못함"] --> LI
  VR["VariableRejection"] -->|"수업의 초깃값, 최댓값"| LI
  VR -->|"학생이 바꾼 값"| CR["CommandRejection"]
  DE["derive의 Error"] -->|"초깃값 계산"| LI
  DE -->|"실행 중 계산"| CR
```

예를 들어 그래프의 `family`가 잘못되면 `resolve`는 `['family']`를 반환한다. `validateLesson`은 이를 `['components', 0, 'props', 'family']`로 바꿔 수업 전체에서 찾을 수 있게 한다.

| 유스케이스 | 실패 타입                 | 받는 방법            |
| ---------- | ------------------------- | -------------------- |
| UC-2       | `PluginRegistrationError` | 예외. 앱 시작을 중단 |
| UC-3, UC-4 | `LessonIssue[]`           | `Result`의 `error`   |
| UC-5       | `CommandRejection`        | `Result`의 `error`   |
| UC-6       | `GradingRejection`        | `Result`의 `error`   |

## 5. 타입으로 찾아보기

직접 만드는 타입만 알아도 엔진을 사용할 수 있다. 나머지는 함수가 돌려주거나 엔진 안에서 오간다.

| 타입                                                    | 만드는 쪽                        | 사용하는 쪽                | 유스케이스 |
| ------------------------------------------------------- | -------------------------------- | -------------------------- | ---------- |
| `ComponentSpec`, `QuestionSpec`                         | **교과 개발자**                  | `defineComponent`          | UC-1       |
| `LearningPlugin`                                        | **교과 개발자**                  | `createRegistry`           | UC-1, 2    |
| `ComponentDefinition`                                   | `defineComponent`                | 레지스트리, 검증 함수      | UC-1, 3    |
| `ComponentRegistry`                                     | `createRegistry`                 | 검증 함수                  | UC-2–4     |
| `ComponentLookup`                                       | `ComponentRegistry.lookup`       | 검증 함수                  | UC-3, 4    |
| `ResolvedComponent`                                     | `ComponentDefinition.resolve`    | 검증 함수, Runtime         | UC-3–5     |
| `Grader`                                                | `ResolvedComponent.createGrader` | `gradeAnswer`              | UC-3, 6    |
| `AuthorLessonDefinition`과 그 안의 변수, 컴포넌트, 평가 | **교사의 저작 결과**             | `validateLesson`           | UC-3       |
| `AuthorLesson`                                          | `validateLesson`                 | 서버, `gradeAnswer`        | UC-3, 4, 6 |
| `LearnerLesson`, `LessonComponent`                      | `toLearner`, `openLearnerLesson` | `createRuntime`            | UC-4, 5    |
| `RuntimeOptions`                                        | **앱**                           | `createRuntime`            | UC-4       |
| `RuntimeCommand`                                        | **화면, 튜터**                   | `LearningRuntime.dispatch` | UC-5       |
| `RuntimeSnapshot`, `CommandOutcome`                     | `LearningRuntime`                | 화면, 튜터                 | UC-4, 5    |
| `Grade`                                                 | `QuestionSpec.grade`             | 서버                       | UC-6       |
