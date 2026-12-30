# 여러 함수를 함께 그리는 그래프 인터페이스 설계

- 관련 명세 [LEARN-GRAPH](../specs/function-graph.md), [LEARN-ENGINE-22](../specs/learning-engine.md), [LEARN-PREVIEW-28](../specs/learning-preview.md)
- 설계 수준과 선택 이유 — **변경**. `contract`의 연결 규칙과 `renderer-react`의 화면 명세를 확장하고, 수학 패키지에 컴포넌트를 하나 추가한다. 두 앱의 주소와 채점 주소도 바뀐다.
- 구현 진입 판정 — **진입 가능**. 바뀌는 선언을 실제 소스로 작성하고 타입 검사를 통과했다.

## 인수 조건과 호출 계약

| 인수 조건 ID          | 호출자 → 책임 모듈                    | 공개 진입점과 타입 선언 위치                                                   | 검증 방법                                         |
| --------------------- | ------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------- |
| LEARN-ENGINE-22       | 교과 개발자 → contract                | `packages/contract/src/component.ts` `BindingNames`, `ComponentDefinition`     | unit. 이름이 속성에 따라 달라지는 시험용 컴포넌트 |
| LEARN-GRAPH-01–02     | 사용자 → 앱 → components-math         | `packages/components-math/src/react/mixed-graph-view.tsx` `mixedGraphView`     | e2e. 실제로 빌드한 두 앱                          |
| LEARN-GRAPH-03, 11    | components-math 내부                  | `packages/components-math/src/react/formula.ts` `formulaOf`                    | unit. 결정표                                      |
| LEARN-GRAPH-04, 09–10 | 앱 → renderer-react → components-math | `mixedGraphView`, `functionGraphView`                                          | unit. jsdom에서 조작하고 엔진 값과 비교           |
| LEARN-GRAPH-05–06     | 저작 → contract → components-math     | `packages/components-math/src/mixed-graph.ts` `mixedGraph`                     | unit. `validateLesson`과 `createRuntime`          |
| LEARN-GRAPH-07        | components-math 내부                  | `packages/components-math/src/graph-function.ts` `reachOf`, `graph-layout.ts`  | unit. 변수 값의 조합                              |
| LEARN-GRAPH-08        | components-math 내부                  | `packages/components-math/src/react/formula-layout.ts` `placeFormulas`         | unit. 글자 상자의 겹침 검사                       |
| LEARN-PREVIEW-28      | 사용자 → 앱 → answer-http             | `apps/*/lib/lessons.ts` `findLesson`, `apps/*/app/lessons/[lessonId]/page.tsx` | e2e                                               |

### 수업에 적는 함수

```json
{
    "type": "math.functionGraph",
    "version": 2,
    "props": {
        "functions": [
            { "family": "linear", "a": "slope", "b": 1 },
            { "family": "quadratic", "a": 1, "b": 0, "c": 0 },
            { "family": "exponential", "base": "base" }
        ],
        "probes": [1, 2, 3]
    },
    "bindings": { "slope": "line-slope", "base": "growth-base" }
}
```

- 계수에 숫자를 쓰면 고정한 수, 글자를 쓰면 변수를 연결할 자리의 이름이다. 두 뜻을 값의 형식으로 구분하므로 ‘연결했는지’를 나타내는 속성을 따로 두지 않는다.
- 같은 이름을 여러 계수에 쓰면 변수 하나가 함께 바꾼다.
- 계수의 이름은 교과서의 y = ax + b, y = ax² + bx + c를 따른다. 지수함수는 버전 1과 같이 `base`를 쓴다.
- 함수는 네 개까지다. 색각 이상에서도 구분되는 색이 네 가지이고, 함수식이 그림을 가리지 않는 수다.

### BindingNames, defineComponent, defineView

- 입력과 전제 — 연결할 자리의 이름을 목록으로 적거나 속성을 받아 목록을 반환하는 순수 함수로 적는다. 함수에는 검사를 통과한 속성만 전달한다. `defineComponent`와 `defineView`가 같은 타입을 쓴다.
- 정상 결과와 값의 부재 — 이름은 속성이 정해져야 알 수 있으므로 `ResolvedComponent.bindings`가 갖는다. `ComponentDefinition.bindings`는 이름이 고정된 컴포넌트에만 있고, 속성에 따라 달라지면 생략된다.
- 상태 소유자와 불변식 — 상태가 없다. 검증은 필요한 이름이 모두 연결됐고 그 밖의 이름이 없다는 것을 보장한다. 화면은 이 결과에 기대어 `variable(이름)`을 읽는다.

속성이 틀렸고 이름이 고정되지 않았으면 어떤 이름이 맞는지 알 수 없다. 이때는 속성의 문제와 없는 변수의 문제만 알린다. 이름이 고정된 컴포넌트는 지금처럼 속성과 연결의 문제를 함께 알린다.

### mixedGraph

- 입력과 전제 — 위 형식의 속성이다. 스키마가 함수의 개수, 종류, 계수의 형식을 검사한다.
- 정상 결과와 값의 부재 — 관찰값은 함수마다 `{ function, points }`다. `function`에는 변수의 현재 값을 넣은 계수가 있어 화면과 이후의 튜터가 연결을 다시 풀지 않는다.
- 상태 소유자와 불변식 — 상태가 없다. 관찰값과 화면의 선은 같은 `evaluate`로 계산한다.

### FunctionPlot, layoutGraph, placeFormulas

- 입력과 전제 — 선의 목록을 받는다. 선마다 `evaluate`, 관찰점, 함수식이 필수다. 버전 1의 화면은 선을 하나 넘긴다.
- 정상 결과와 값의 부재 — 축과 눈금은 하나, 선마다 곡선·관찰점·함수식이 하나씩이다. 선이 하나이면 이전과 같은 위치에 함수식을 놓는다.
- 상태 소유자와 불변식 — 상태가 없다. 함수식은 다른 함수식과 축 이름에 겹치지 않는다. 자기 선에 가장 가깝거나 점선으로 자기 선의 꼭대기와 이어진다.

함수식의 자리는 꼭대기가 높은 선부터 정한다. 꼭대기 위에서 시작해 가까운 순서로 찾으며, 앞의 조건을 만족하는 자리가 없을 때만 다음 조건을 쓴다.

1. 선, 관찰점, 다른 글자를 가리지 않고 자기 선에 가장 가까운 자리. 꼭대기에서 멀리 떨어진 자리는 제외한다.
2. 선, 관찰점, 다른 글자를 가리지 않는 자리. 꼭대기까지 점선으로 잇는다. 점선은 다른 글자를 지나지 않는다.
3. 다른 글자만 가리지 않는 자리. 역시 점선으로 잇는다.

글꼴을 재지 않고 글자 수로 너비를 어림한다. 선이 둘 이상이면 그림 위쪽에 글자 한 줄을 더 놓을 자리를 둔다.

`reachOf`는 변수의 최솟값과 최댓값을 모두 조합해 세로축에 넣을 값을 구한다. 정해진 x에서 일차·이차함수는 계수마다 일차식이고 지수함수는 밑에 따라 한 방향으로만 변하므로, 가장 크거나 작은 값은 항상 범위의 끝에서 나온다. 0과 관찰할 x를 모두 포함하는 구간을 촘촘히 계산해 포물선의 꼭짓점도 넣는다.

### 앱의 주소

- `/lessons/<수업 ID>`에서 수업을 연다. `/`는 지금처럼 `exponential-01`을 연다. 없는 ID이면 404다.
- 채점 주소는 `/api/lessons/<수업 ID>/answers`로 바꾼다. 문제 ID는 수업 안에서만 유일하므로 주소에 수업을 적어야 다른 수업의 정답으로 채점하지 않는다. 이전 주소 `/api/answers`는 두 앱의 화면만 사용했으므로 함께 옮기고 삭제한다.

### 실패 처리

| 실패 조건                         | 호출자가 받는 결과    | 실패 후 남는 상태 | 처리 주체와 복구 방법                         |
| --------------------------------- | --------------------- | ----------------- | --------------------------------------------- |
| 함수 목록이나 계수의 형식이 틀림  | `invalidProps`와 위치 | 실행하지 않는다   | 저작 계층이 위치를 알리고 다시 요청한다       |
| 계수에 적은 이름을 연결하지 않음  | `missingBinding`      | 실행하지 않는다   | 위와 같다                                     |
| 연결한 밑이 실행 중에 0 이하가 됨 | `derivationFailed`    | 이전 값과 화면    | 화면이 이유를 알린다. 학생이 다른 값을 고른다 |
| 없는 수업의 주소                  | 상태 404              | 없다              | 사용자가 주소를 확인한다                      |
| 화면과 수업의 연결 이름이 다름    | `incompatibleView`    | 실행하지 않는다   | 배포한 코드의 오류다. 앱이 기록한다           |

## GoF 디자인 패턴 결정

- 인수 조건과 설계 문제 — LEARN-GRAPH-01, 03에서 함수의 종류마다 계산과 표기가 다르다. LEARN-ENGINE-22에서 연결할 이름을 정하는 방법이 컴포넌트마다 다르다.
- 후보와 결정

| 후보        | 결정   | 근거                                                                                                                                                              |
| ----------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Strategy    | 재사용 | 버전 2도 기존 `ComponentDefinition`과 `ComponentView`를 구현한다. `runtime`과 `LearningView`는 고치지 않는다. `FunctionPlot`은 선마다 받은 `evaluate`만 호출한다. |
| Interpreter | 미적용 | 식의 문법을 해석하지 않는다. 함수의 종류가 셋으로 정해져 있다.                                                                                                    |
| Composite   | 미적용 | 함수 안에 함수를 넣지 않는다. 한 단계의 목록이다.                                                                                                                 |
| Visitor     | 미적용 | 종류별 연산이 계산과 표기 두 가지다. 구분 가능한 유니온을 `switch`로 처리하면 종류를 추가했을 때 빠진 곳을 타입 검사가 알려 준다.                                 |

- 역할과 협력 — `inspectComponent`가 `resolve`로 속성을 검사하고, 그 결과의 `bindings`로 연결을 검사한다. 실행하면 `derive`가 계수를 읽어 관찰값을 만들고, 화면이 관찰값의 `function`으로 선과 함수식을 만든다.
- 검증 시나리오 — 버전 1과 2를 한 수업에 넣어도 `runtime`과 `renderer-react`의 실행 절차가 같다. 함수 목록만 바꿔 연결할 이름의 개수를 바꾼다.

## 의존 관계와 영향 범위

- 의존 방향과 이유 — 새 의존은 없다. `renderer-react`와 `components-math`는 지금처럼 `contract`를 참조한다.
- 호환성 — `bindings`에 목록을 적은 기존 컴포넌트와 화면은 고치지 않아도 된다. `ComponentDefinition.bindings`가 선택 속성이 되지만 이를 읽는 곳은 `contract` 안의 `component-check.ts`뿐이다. 이전 명세를 모두 받으므로 `CONTRACT_VERSION`은 1로 유지한다.
- 변경 순서 — `contract` → `renderer-react` → `components-math` → 수업 파일 → 두 앱.
- 병렬 개발 — 한 사람이 순서대로 작업한다.

## 구현 진입 전 검증 기록

| 검증 항목                  | 근거                                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------ |
| 인수 조건과 검증 방법      | 통과. LEARN-GRAPH-01–11, LEARN-ENGINE-22, LEARN-PREVIEW-28이 공개 진입점과 테스트에 연결됐다.    |
| GoF 패턴 결정              | 통과. 기존 Strategy의 역할을 유지하고 다른 패턴을 쓰지 않는 이유를 적었다.                       |
| 상태 소유권과 불변식       | 통과. 새 상태가 없다. 계수의 현재 값은 엔진의 변수에만 있다.                                     |
| 입력·결과·실패 처리        | 통과. 실패마다 결과, 남는 상태, 처리 주체를 적었다.                                              |
| 의존 방향과 외부 작업 대체 | 통과. 새 의존과 외부 작업이 없다.                                                                |
| 호출자 영향과 작업 경계    | 통과. 목록으로 적은 기존 `bindings`는 그대로 동작한다. 채점 주소를 쓰는 곳은 두 앱의 화면뿐이다. |
| 계약 선언 검사             | 통과. `contract`와 `renderer-react`의 바뀐 선언이 `pnpm typecheck` 대상이다.                     |

- 미결정 사항과 해결 방법 — 계약을 막는 항목은 없다. 3차원 그래프의 함수식 위치는 도입할 때 정한다.
