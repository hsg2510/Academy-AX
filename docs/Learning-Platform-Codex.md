# Learning Platform | 제품 설계와 Codex 첫 세션 지침

2026-12-28 · 신규 프로젝트 · 설계 기준 1.0 · 한국 중·고등학생 대상

> **Codex 시작 지시**  
> 이 문서 전체를 신규 프로젝트의 제품 요구사항과 첫 세션 작업 지침으로 사용해줘. 현재 저장소를 읽기 전용으로 조사하고, 문서 마지막의 ‘첫 세션 보고서’ 순서대로 한국어로 답해줘. 이번 세션의 첫 작업은 설계 검토까지야. 사용자가 구현을 요청할 때까지 파일 작성·수정, 패키지 설치, 프로젝트 초기화, Git 변경, 배포를 하지 마.

**첫 번째 데모**는 교사가 채팅으로 지수함수 문제를 만들고 한 부분만 수정한 뒤, 학생이 그 문제를 열어 그래프를 조작하고 튜터에게 질문하는 과정이다. 같은 수업이 브라우저 없이도 실행되고 검증되어야 한다.

## 1. 새 세션에서 먼저 확인할 것

1. 현재 경로, 적용되는 AGENTS.md, README, docs, 패키지 설정과 실제 소스를 확인한다. 빈 폴더에 이 파일 하나만 있어도 설계 검토를 진행한다. 기존 ZIP이나 이전 대화를 다시 요청할 필요는 없다.
2. Git 저장소라면 현재 브랜치, 작업 트리, 최근 커밋과 스테이징 전후 차이를 읽는다. 미커밋 작업의 소유권이나 의도를 추정하지 않는다. Git 이력이 없으면 확인 불가로 기록한다.
3. 이전 코드와 아래 **목표 설계**를 구분한다. 새 사용자 지시를 우선하며, 과거 문서에서 채택한 Canvas 우선 개발 계획은 3절의 결정으로 갱신한다. 현재 저장소 규칙과 충돌하면 영향을 설명한다.
4. 발견한 사실, 권장안, 미결정을 구분한다. 구현 상태를 말할 때는 근거 파일과 심벌을 제시한다. 실행하지 않은 검사는 미검증으로 남긴다. 기술을 선택할 때는 최신 공식 자료에서 호환성, 유지보수와 상업 이용 조건을 확인한다.
5. 이 문서는 이전 설계 문서 13개의 핵심 내용과 후속 변경 요구를 통합했다. 본문에 나온 패키지명과 API는 설계안이다. 외부 npm 이름을 확보했거나 구현이 완료됐다는 의미는 없다.

## 2. 제품과 사용자

| 사용자             | 하려는 일                                | 제품이 제공할 경험                                   |
| ------------------ | ---------------------------------------- | ---------------------------------------------------- |
| 교사·콘텐츠 기획자 | 수업 목표를 설명하고 문제를 반복 수정    | 채팅, 실행 가능한 미리보기, 저장·버전 복구·배포      |
| 학생               | 예측하고 조작한 뒤 관찰 근거로 답을 수정 | 상호작용하는 수학 객체, 풀이, 피드백, 단계별 힌트    |
| 교과 개발자        | 새 교구와 문제 유형 추가                 | 공개 계약에 맞춘 독립 npm 플러그인, 검증 도구와 예제 |

Brilliant의 관찰·발견 과정, Khanmigo의 단계별 발문, 교사용 저작 도구의 재사용과 배포 방식을 참고한다. 첫 교과는 수학이다. 향후 학년·단원·성취기준을 연결하고 물리·화학·생명과학으로 확장한다. 종합 LMS, 학부모 화면, 고급 학습 분석은 후속 범위다.

### Studio에서 허용하는 조작

- **왼쪽 채팅**에서 수업 생성, 문제 추가·삭제, 문구·수식·레이아웃·힌트·평가 규칙 변경을 요청한다. AI는 변경한 항목, 유지한 항목, 검증 결과를 짧게 설명한다.
- **오른쪽 Preview**에서 교사는 학생처럼 그래프를 조작하고 답을 제출하며 튜터를 시험한다. 미리보기에서 바꾼 밑과 제출한 답은 새로 시작하면 초기화된다. 제작용 채팅과 튜터 체험 대화의 세션 및 권한을 분리한다.
- 새 수업, 열기, 저장, 변경 비교, 버전 복구, 미리보기 초기화, 배포는 일반 버튼으로 제공할 수 있다. AI의 수정과 배포 권한은 분리한다.
- 객체 드래그 배치, 리사이즈, 회전, 레이어·속성 패널, 블록 편집기, 직접 JSON 편집, 타임라인, 시각적 이벤트·분기 편집, 공동 편집은 MVP에서 제외한다. **학생이 그래프나 실험 객체를 드래그하는 기능은 유지한다.**

## 3. 기술 결정 기록

| 결정                               | 상태                  | 이유와 대가                                                                                                              |
| ---------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| ADR 001 · Ports & Adapters         | 유지                  | 업무 규칙을 UI·DB·모델 SDK와 분리한다. 앱에서 조립하는 코드와 계약 테스트가 필요하다.                                    |
| ADR 002 · Canvas 우선 저작         | 저작 방식에 한해 대체 | 과거에는 위치 관계 편집을 위해 절대 좌표를 택했다. 기존 좌표 데이터 해석과 학생용 시각화에는 여전히 의미가 있다.         |
| ADR 003 · 채팅 전용 저작           | 채택                  | 교사가 자연어로 생성·수정한다. 정밀 배치가 어려워지고 모델의 누락·과잉 수정 위험이 생기므로 변경 비교와 복구가 필요하다. |
| ADR 004 · npm 패키지 기반 모노레포 | 채택                  | 기능별 테스트와 재사용을 지원한다. 과도한 버전·빌드 비용을 피하도록 경계마다 독립 소비자 또는 독립 검증 근거를 둔다.     |
| ADR 005 · 컴포넌트 플러그인        | 채택                  | 교과 확장을 등록으로 처리한다. 호환성, 중복 등록, 렌더러 누락을 검사한다.                                                |
| ADR 006 · Headless Learning Engine | 채택                  | Node.js에서 생성 결과와 학습 동작을 반복 검증한다. 화면 품질·접근성·교육적 정확성은 별도 검수한다.                       |

향후 Visual Editor, Block Editor, 파일 가져오기, PDF 변환, 일괄 생성은 같은 AuthoringPort에 연결하는 입력 어댑터 후보로 둔다. 지금은 구현하지 않는다. 새 편집 방식에서 필요한 레이아웃 정보와 마이그레이션 비용은 별도로 평가한다.

## 4. 과거 프로젝트의 실제 기준선

2026-12-27의 보완본 기록이다. 신규 프로젝트의 완료 목록으로 옮기지 않는다.

| 과거 근거                            | 확인했던 동작                                                                       | 신규 설계에 반영할 점                                                                      |
| ------------------------------------ | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| packages/domain · Lesson v1          | 760×580 예제, elements 배열, id·kind·bounds, variables.base, text·graph·slider·quiz | 의미와 레이아웃을 분리한다. 기존 기획 예시의 components와 실물 elements를 혼동하지 않는다. |
| packages/application · createEditor  | getLesson, move, subscribe, save                                                    | 좌표 이동에 묶인 EditorPort를 의미 기반 AuthoringPort로 대체한다.                          |
| packages/application · createRuntime | getState, subscribe, changeVariable, answer, ask                                    | 상태 전이는 Runtime에, 모델 호출은 Tutor에 둔다.                                           |
| apps/studio · BrowserRepository      | localStorage 저장, JSON.parse 후 타입 단언                                          | 입력 검증과 공유 저장소가 필요하다.                                                        |
| apps/learn · sample                  | Studio와 다른 포트에서 고정 샘플을 로드                                             | 저장소와 배포 버전을 명시적으로 연결한다. 포트를 맞추는 것만으로 해결되지 않는다.          |
| packages/ui                          | Graph만 공통 사용, kind 분기, 클라이언트 정답 비교                                  | 동일 렌더러, 플러그인 등록, 평가 정보 분리를 도입한다.                                     |
| MockTutor                            | 문장에 3이 있으면 base를 3으로 설정                                                 | “13”을 잘못 처리한다. 의도와 허용 범위를 검증한다.                                         |

구형 ZIP에는 Git 이력과 lockfile이 없었다. 당시 Node 24의 임시 복사본에서 이동·불변성, 메모리 저장, 변수 범위, 답안 인덱스, 모의 튜터를 확인했다. Vitest 코드 2건은 있었으나 전체 설치·빌드·브라우저 검증은 완료하지 않았다. 이 결과를 신규 코드의 테스트 성적으로 사용하지 않는다.

## 5. 앱과 패키지의 책임

TypeScript, pnpm Workspace, Turborepo 기반의 모노레포를 기본으로 한다. npm 패키지는 배포 단위와 재사용 경계다. 각 패키지를 별도 서버로 운영할 필요는 없다.

- **apps/studio**는 제작 채팅과 Preview를 조립한다.
- **apps/learn**은 배포된 수업과 학생 세션 및 튜터를 조립한다.
- **서버 진입점**은 인증·권한, 모델 및 저장소 연결, 정답 보호를 담당한다. 첫 단계에서는 한 앱의 서버 라우트를 공유 API로 쓰거나 별도 apps/api를 둘 수 있다. 실제 배포와 두 앱의 접근 경로를 비교해 하나를 권고한다.
- **contents/**는 검증용 수업과 예상 결과, **tests/**는 패키지 통합 및 브라우저 시나리오를 둔다. 단위 테스트는 각 패키지에 둔다.

### 초기 10개 패키지 후보

아래 이름에는 임시 scope `@learning/`을 붙인다. ‘내부 의존’은 허용하는 직접 참조의 상한이다. 사용하지 않는 의존성은 선언하지 않는다.

| 패키지             | 소유하는 책임과 공개 API 후보                                                    | 내부 의존                                                   |
| ------------------ | -------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| content-schema     | 수업·변수·수정 명령·리비전 참조 타입, parseContent, 형식 버전 검사               | 없음                                                        |
| component-registry | ComponentDefinition, LearningPlugin, createRegistry, 메타데이터 조회와 등록 검증 | content-schema                                              |
| runtime            | createRuntime, dispatch, snapshot, subscribe, 변수·이벤트·평가·흐름              | content-schema, component-registry                          |
| authoring          | AuthoringPort, GenerationPort, ContentRepository, 초안 생성·부분 수정·검증·복구  | content-schema, component-registry, runtime                 |
| tutor              | TutorPort, TutorModelPort, 허용 도구, 학습 맥락 축약과 명령 정책                 | content-schema, component-registry, runtime                 |
| renderer-react     | LearningView, 렌더러 등록·조회, 상태 구독과 사용자 입력 변환                     | content-schema, component-registry, runtime                 |
| components-basic   | text, slider, multiple-choice의 정의·동작·별도 React 뷰                          | content-schema, component-registry, 뷰에서만 renderer-react |
| components-math    | 함수 그래프와 수식의 정의·수학 규칙·별도 React 뷰                                | content-schema, component-registry, 뷰에서만 renderer-react |
| llm-adapters       | 제작·튜터용 모델 포트 구현, 모의 응답과 제공자 SDK 매핑                          | authoring, tutor                                            |
| storage-adapters   | 메모리와 영속 저장소 구현, 원자적 저장과 버전 충돌 처리                          | authoring, content-schema                                   |

**기능을 최대한 분리하되 소비자 관점에서 검증한다.** 학습 엔진만 쓰는 앱에 모델 SDK나 수학 UI가 설치되는지, 수학 패키지를 빼도 기본 문제를 실행할 수 있는지 확인한다. 별도 소비자, 플랫폼 종속성, 릴리스 주기, 독립 테스트가 있으면 우선 분리한다. 빈 패키지를 미리 만들지는 않는다.

### 의존성 그래프

화살표는 호출 순서와 별개로 소스가 참조하는 방향이다. 앱의 조립 코드는 필요한 플러그인과 어댑터를 선택한다.

```mermaid
flowchart TD
  Apps["Studio · Learn · 서버"] --> UI["renderer-react"]
  Apps --> Adapters["llm / storage adapters"]
  Apps --> Plugins["basic / math plugins"]
  Adapters --> Cases["authoring / tutor"]
  Cases --> Engine["runtime"]
  UI --> Engine
  Plugins --> Registry["component-registry"]
  Engine --> Registry
  Registry --> Schema["content-schema"]
```

- 도메인 규칙은 해당 책임을 소유한 패키지에 둔다. 공통으로 쓰는 순수 타입은 낮은 계층에 둔다. 여러 패키지에 같은 Lesson 타입을 복제하지 않는다.
- 포트는 소비하는 쪽이 소유한다. 예를 들어 authoring이 GenerationPort를 정의하고 llm-adapters가 구현한다. authoring은 구현체를 import하지 않는다.
- runtime은 구체적인 교과 패키지, tutor, authoring, React, Next.js, 브라우저 API, SDK, DB를 참조하지 않는다. 플러그인 실행 계약은 registry가 소유한다. 필요 상태와 명령은 좁은 데이터 계약으로 전달한다.
- TypeScript 타입 전용 import도 경계 검사 대상이다. 순환 의존이 생기면 계약 소유권을 재검토한다. 모든 타입을 shared로 몰아넣지 않는다.

### 패키지별 개발과 배포

1. 워크스페이스는 apps/*와 packages/*를 시작점으로 둔다. 각 패키지는 자체 package.json, src/index.ts, tsconfig, tests, README, 버전과 빌드 산출물을 가진다. 공통 컴파일러 설정은 상속할 수 있다.
2. 빌드한 JS와 선언 파일을 exports로 공개한다. 다른 패키지의 src, dist, 상대경로 또는 비공개 하위 경로 참조를 금지한다. 내부 패키지는 workspace 프로토콜로 선언한다. React 뷰가 필요한 경우 React 버전 중복을 방지한다.
3. 패키지별 build, typecheck, test가 가능해야 한다. Turborepo는 의존 패키지의 선행 빌드와 캐시를 관리한다. CI는 순환 및 금지 참조 검사, 단위 테스트, tarball 설치 검사와 E2E를 분리한다.
4. npm 배포는 기본 비활성이다. private workspace에서 시작하고 외부 등록·공개·배포는 사용자 승인 후 수행한다. Changesets와 SemVer로 독립 변경 이력을 관리하는 방안을 검토한다. 런타임 계약의 호환성을 깨는 변경에는 전환 지침이 필요하다.
5. 향후 추출 후보는 content-model, expression-engine, assessment, event-system, state-store, learning-flow, student-model, content-validation, tutor-tools, 2D·3D 렌더러, 과목별 플러그인과 제공자별 어댑터다. 실제 사용처와 변경 비용을 근거로 결정한다.

## 6. 플러그인 계약

컴포넌트 정의는 UI와 독립적인 데이터 및 실행 규칙을 제공한다. 아래는 공개 표면의 축약안이다.

```ts
interface LearningPlugin {
    id: string;
    version: string;
    components: readonly ComponentDefinition[];
}
interface ComponentDefinition {
    type: string;
    version: number;
    description: string;
    propertiesSchema: JsonSchema;
    capabilities: {
        bindings: readonly BindingSpec[];
        events: readonly EventSpec[];
        actions: readonly ActionSpec[];
    };
    validate(props: unknown, context: ValidationContext): readonly Issue[];
}
```

- **정의와 실행**은 기본 진입점, React 뷰는 별도 공개 진입점(예: `@learning/components-math/react`) 또는 별도 뷰 패키지로 제공한다. 기본 진입점은 뷰를 재수출하지 않는다. Node 소비자에게 React 설치가 강제되는지 깨끗한 소비 프로젝트에서 확인한다.
- **등록** 시 앱이 신뢰한 플러그인만 명시적으로 등록한다. 타입과 계약 버전을 키로 삼아 중복, 미지원 버전, 잘못된 속성, 충돌하는 이벤트를 거부한다. 초기 등록 후 스냅샷을 고정한다.
- **AI**에는 등록한 타입의 설명, 속성 규격, 바인딩, 이벤트와 허용 액션만 직렬화해 전달한다. 모델이 패키지를 설치하거나 임의 모듈을 로드하지 못하게 한다.
- **실행**은 기본 명령 또는 사전 등록한 순수 핸들러가 담당한다. 수업 JSON에는 함수 구현을 넣지 않는다. View는 타입·계약 버전별로 찾고, 배포 전 모든 표시 대상에 View가 있는지 별도 확인한다.
- **확장 시험**으로 geometry 플러그인 하나를 가정한다. 새 타입의 정의·행동·뷰·테스트와 앱 등록만으로 기존 명령 범위의 활동이 작동해야 한다. 새로운 물리 연산처럼 기존 규칙으로 표현할 수 없는 동작은 별도 계약 확장으로 기록한다.

## 7. 수업 데이터와 버전

최신 검증을 통과한 **Content Definition**이 콘텐츠의 기준이다. 모델의 대화 기억이 사라져도 현재 수업을 다시 읽어 편집할 수 있어야 한다. 기본 레이아웃은 의미와 순서에 따라 자동으로 배치한다. 그래프 좌표나 실험 공간의 위치는 해당 객체 속성으로 한정한다.

다음은 v1과의 혼동을 피하기 위해 v2로 표시한 **제안 예시**다. 정답을 포함한 제작자·서버 전용 원본이다.

```json
{
    "schemaVersion": 2,
    "id": "exponential-01",
    "title": "밑이 바뀌면 그래프는 어떻게 달라질까?",
    "objective": "x의 부호에 따라 밑의 변화가 함수값에 미치는 영향을 설명한다.",
    "variables": {
        "base": { "type": "number", "initial": 2, "min": 1.2, "max": 4, "step": 0.1 }
    },
    "components": [
        {
            "id": "intro",
            "type": "basic.text",
            "version": 1,
            "props": { "text": "x를 2로 고정한 뒤 밑을 바꿔 보세요." }
        },
        {
            "id": "plot",
            "type": "math.functionGraph",
            "version": 1,
            "props": { "family": "exponential" },
            "bindings": { "base": "base" }
        },
        {
            "id": "control",
            "type": "basic.slider",
            "version": 1,
            "props": { "label": "밑" },
            "bindings": { "value": "base" }
        },
        {
            "id": "q1",
            "type": "basic.multipleChoice",
            "version": 1,
            "props": {
                "question": "x > 0에서 밑이 커지면 함수값은?",
                "options": [
                    { "id": "up", "text": "증가한다" },
                    { "id": "down", "text": "감소한다" }
                ]
            }
        }
    ],
    "assessment": {
        "q1": {
            "correctOptionId": "up",
            "hints": ["x가 1일 때 두 값을 비교해 보세요."],
            "explanation": "양의 지수에서 양의 밑이 커지면 함수값도 커집니다."
        }
    },
    "tutorPolicy": { "strategy": "socratic", "allowDirectAnswer": false }
}
```

| 구분                | 의미와 호환성                                                      |
| ------------------- | ------------------------------------------------------------------ |
| npm 패키지 버전     | 배포 코드의 공개 API. SemVer로 관리한다.                           |
| schemaVersion       | 수업 문서 구조. 지원하지 않는 버전은 원본 보존 후 오류를 반환한다. |
| component version   | 타입별 속성과 행동 계약. 지원 버전 및 변환기를 명시한다.           |
| revisionId          | 같은 수업의 불변 변경 기록. 작성 기준인 baseRevisionId를 확인한다. |
| publishedRevisionId | 학생에게 배포할 특정 검증본. 새 초안과 독립적으로 유지한다.        |

v1 가져오기가 필요하면 elements의 kind를 등록 타입에 매핑하고 slider의 범위와 variables 초깃값을 통합한다. correctIndex는 선택지 ID로 변환한다. 좌표 순서가 읽기 순서를 보장하지 않으면 교사 검토 대상으로 남긴다. 원본과 변환 결과를 모두 유지한다. 기존 데이터가 없으면 변환기 구현은 보류한다.

## 8. 채팅 기반 AI Authoring

### 책임과 상태

| 상태                  | 소유자                 | 수명과 경계                                                     |
| --------------------- | ---------------------- | --------------------------------------------------------------- |
| 제작 대화             | Studio 제작 세션       | 수정 의도 파악용. 복원 시 필요한 대화만 사용                    |
| 수업 정의와 변경 기록 | Authoring + Repository | 검증 완료본만 저장. 원본과 이전 버전을 보존                     |
| Preview 상태          | 교사별 Runtime         | 리비전 전환·초기화 시 재생성. 학생 기록에 쓰지 않음             |
| 학생 실행 상태        | 학생별 Runtime         | 학생·수업·배포 버전·시도 ID로 격리                              |
| 학습 이력             | 권한을 가진 서버       | 제출·피드백 등 필요한 이벤트만 보존. 최소 수집과 보존 정책 검토 |

### 요청 한 건의 처리 과정

1. 교사의 편집 권한을 확인하고 수업 ID, 기준 리비전, 현재 정의와 사용 가능한 플러그인 목록을 준비한다.
2. GenerationPort가 자연어를 구조화한 결과로 변환한다. 최초 생성에는 완전한 정의, 기존 수정에는 대상 ID를 명시한 명령을 우선한다. 전체 재작성은 광범위한 수정이 필요할 때만 변경 범위를 표시해 제안한다.
3. 예를 들어 “슬라이더 최댓값을 5로 바꾸고 음수 구간 문제를 추가해줘”는 변수 범위 수정과 q2 추가로 해석한다. 그래프·q1·정답·튜터 규칙의 기존 ID와 내용을 유지한다.
4. 원본 복사본에 명령을 적용한다. 구조 → 타입·버전 → ID·참조 → 바인딩·이벤트 → 수식·정답 → 권한·변경 범위 → Headless 실행을 검사한다. 검사 비용과 이벤트 연쇄 횟수에 한도를 둔다.
5. 실패하면 수정 전 상태와 배포본을 유지한다. 문제가 있는 경로, 이유, 가능한 수정안을 반환한다. 모호한 요청은 결과에 영향을 주는 부분만 질문한다.
6. 성공하면 변경 요약과 후보 Preview를 표시한다. 확정 저장 시 기준 버전이 달라졌다면 덮어쓰지 않고 차이를 보여준다. 저장은 새 불변 리비전을 만들고, 복구도 이전 내용을 바탕으로 새 리비전을 만든다.
7. 제작자가 검수한 버전만 별도 배포한다. 학생이 실행하던 버전은 수업 중 교체하지 않는다.

### 공개 포트 초안

```ts
interface AuthoringPort {
    propose(input: EditRequest): Promise<ValidatedProposal | Rejection>;
    save(proposalId: string, baseRevisionId: string | null): Promise<Revision>;
    restore(contentId: string, revisionId: string, baseRevisionId: string): Promise<Revision>;
    publish(contentId: string, revisionId: string): Promise<Publication>;
}
interface GenerationPort {
    generate(context: AuthoringContext): Promise<unknown>;
}
interface ContentRepository {
    load(contentId: string, revisionId?: string): Promise<Revision | null>;
    commit(candidate: Candidate, expectedRevisionId: string | null): Promise<Revision>;
    publish(contentId: string, revisionId: string): Promise<Publication>;
    loadPublished(contentId: string): Promise<Revision | null>;
}
```

제안 ID와 리비전은 권한이 확인된 사용자·수업에 귀속시킨다. 같은 요청의 중복 저장 방지와 충돌 처리 책임은 서버에 둔다. 도메인 검증을 통과하기 전에는 모델 응답을 신뢰하지 않는다. 자유 형식 JavaScript, HTML 실행, eval과 원격 플러그인 로드는 허용하지 않는다.

## 9. Headless Learning Engine

**독립 실행 기준**은 DOM, React, Next.js, Canvas, 외부 모델, DB, 네트워크 없이 Node.js에서 같은 수업을 읽고 관찰 가능한 상태와 이벤트를 검증하는 것이다. UI는 상태를 그리며 명령을 전달한다. 수학 결과와 채점 정책은 UI에 중복 구현하지 않는다.

```ts
// 아래는 목표 API 예시다. 패키지의 실제 존재를 먼저 확인한다.
import { createRegistry } from '@learning/component-registry';
import { basicPlugin } from '@learning/components-basic';
import { mathPlugin } from '@learning/components-math';
import { createRuntime } from '@learning/runtime';

const registry = createRegistry();
registry.register(basicPlugin);
registry.register(mathPlugin);
const runtime = createRuntime({ registry, content: validatedLesson });
runtime.dispatch({ type: 'setVariable', name: 'base', value: 3 });
const state = runtime.snapshot();
```

- **생성** 시 정의와 플러그인 호환성을 검사하고 독립 상태를 만든다. 원본 정의를 직접 변경하지 않는다.
- **변경** 시 사용자·튜터 요청 모두 같은 도메인 규칙을 거친다. 유한한 숫자, 범위와 step, 선택지 ID, 허용된 액션을 검증한다. 실패한 명령은 일부만 반영하지 않는다.
- **관찰**은 읽기 전용 snapshot과 subscribe로 제공한다. 구독 해제, 초기화, 종료를 지원한다. 같은 초기값과 명령열에 대해 동일한 결과를 내도록 시간과 난수가 필요한 경우 주입한다.
- **수학 규칙**은 초기에 지수함수처럼 허용한 식부터 처리한다. 범용 표현식이 필요하면 연산자·함수·깊이·계산량을 제한하고 정의역 밖의 값을 다룬다.
- **채점**은 신뢰된 서버 환경에서 원본 평가 규칙으로 수행한다. 학생용 콘텐츠에서는 정답·비공개 해설을 제거한다. 학생 앱은 공개 정의로 상호작용하고 평가 결과만 받는다. 제작 검증용 엔진과 학생 모드의 입력 타입을 구분한다.
- **검증 한계**는 분명히 한다. 엔진 통과는 화면 겹침, 키보드 접근성, 수업의 교육적 타당성이나 모든 정답의 정확성을 보장하지 않는다. 브라우저 테스트와 교과 검수를 추가한다.

## 10. AI Tutor와 제작 AI의 권한

| 기능 | AI Authoring                                      | AI Tutor                                               |
| ---- | ------------------------------------------------- | ------------------------------------------------------ |
| 대상 | 교사·기획자                                       | 학생 또는 교사의 체험 세션                             |
| 입력 | 현재 정의, 수정 요청, 제한된 변경 이력, 등록 타입 | 공개 수업 목표, 현재 변수, 최근 시도, 허용된 지도 정책 |
| 쓰기 | 검증 대상인 초안 변경 제안                        | 해당 학생 세션에서 허용한 실행 명령                    |
| 금지 | 검수 없는 배포, 임의 코드·저장소 실행             | 원본·정답·점수·평가 규칙 변경, 다른 학생 조회          |

같은 모델을 사용할 수 있어도 시스템 지시, 도구 목록, 대화 기록, 서비스 권한을 분리한다. 서버가 요청의 주체와 권한을 결정한다. 모델이 주체와 역할을 선택하지 않는다.

TutorPort는 질문을 받아 대화 결과를 제공한다. TutorModelPort는 제공자 응답을 받아오는 외부 경계다. tutor는 모델이 제안한 명령을 허용 목록과 대조한 후 Runtime에 전달한다. runtime에서 tutor를 호출하는 역방향 의존은 두지 않는다.

- **조회** — getLearningState, getComponentState, getAnswerHistory. 현재 학생에게 허용된 정보만 반환한다.
- **조작** — setVariable, highlightComponent, showHint. 성공한 실행 결과를 확인한 뒤 설명한다. 강조는 일시적 표현 상태로 관리한다.
- **다음 학습** — requestNextQuestion, suggestNextStep. 등록된 경로에서 후보를 제안한다.
- **MVP**에서는 상태 조회, 밑 변경, 힌트부터 검증한다. “밑을 3으로 바꿔줘”와 “13이 답인가요?”를 구분한다. 실패·시간 초과·만료된 요청을 성공으로 보고하지 않는다.

## 11. 첫 번째 End-to-End 검증 시나리오

| 순서           | 행동                                                               | 관찰할 성공 조건                                                                       |
| -------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| 1. 생성        | “지수함수의 밑을 바꿔 그래프를 관찰하는 객관식 문제를 만들어줘.”   | 설명·그래프·슬라이더·문제·평가·힌트가 유효한 정의로 생성된다.                          |
| 2. 부분 수정   | “범위를 1.2~5로 바꾸고 x가 음수인 문제를 하나 더 추가해줘.”        | 최댓값은 5, 문제는 2개다. 기존 ID와 q1 내용은 유지된다.                                |
| 3. Preview     | 밑을 2에서 3으로 변경한다.                                         | x = 2에서 4 → 9, x = −1에서 1/2 → 1/3이다. 초기값과 기존 배포본은 그대로다.            |
| 4. 저장과 배포 | 수업을 저장·검수·배포한 뒤 Learn에서 연다.                         | 배포한 revisionId와 좌우 화면의 수업 정의가 일치한다. 후속 초안은 노출되지 않는다.     |
| 5. 학습        | 학생이 q1에 ‘감소한다’를 고른다.                                   | 튜터가 x = 1에서 비교하도록 안내한다. 정답과 점수가 클라이언트 명령으로 바뀌지 않는다. |
| 6. 제어        | 학생이 밑을 3으로 변경해 달라고 한다.                              | 적용 결과가 그래프와 튜터에 함께 반영된다. 범위 밖의 값은 거부한다.                    |
| 7. 실패와 복구 | 미등록 타입, 끊긴 참조, 잘못된 식, 오래된 리비전을 각각 입력한다.  | 오류 원인을 구분한다. 기존 정상본을 보존하고 복구 이력이 남는다.                       |
| 8. 격리와 확장 | 두 학생과 Preview를 동시에 열고, 별도 앱에서 수학 플러그인을 뺀다. | 세 상태가 섞이지 않는다. 기본 활동은 실행되고 누락된 수학 타입은 명시적으로 거부된다.  |

초기 자동화에서는 고정 응답 어댑터로 재현성을 확보한다. 실제 모델 연동은 별도 통합 검증으로 구분한다. Mock만 통과한 결과를 실제 생성 성공으로 기록하지 않는다.

## 12. 구현 승인 후 권장 순서

| 단계             | 작업                                                              | 완료 기준                                              |
| ---------------- | ----------------------------------------------------------------- | ------------------------------------------------------ |
| 1. 기준선        | 런타임 버전, 워크스페이스, 공개 API, 의존성 검사, 첫 수업 fixture | 최소 패키지를 독립 빌드하고 순환 참조를 검사한다.      |
| 2. Headless 실행 | 스키마, Registry, 기본·수학 플러그인, Runtime                     | Node에서 정상과 오류 시나리오를 UI 없이 재현한다.      |
| 3. 공용 Preview  | React 렌더러와 Studio·Learn의 동일 수업 실행                      | 화면과 엔진 값이 일치하며 Preview 상태가 격리된다.     |
| 4. AI 제작       | 채팅, 구조화된 생성, 부분 수정, 변경 비교                         | 교사가 코드 작성 없이 시나리오 1~3을 완료한다.         |
| 5. 공유와 복구   | 버전 저장, 배포본 조회, 충돌 처리                                 | 서로 다른 앱에서 같은 배포본을 읽고 복구한다.          |
| 6. 튜터          | 도구 검증, 상태 조회, 단계별 지도                                 | 학생 질문이 허용한 상태만 바꾼다.                      |
| 7. 확장·출시     | 접근성, 인증·권한, 교과 검수, 데이터 최소화, 운영 비용 검토       | 실제 학생에게 제공하기 전 별도의 출시 기준을 통과한다. |

기술 후보는 Next.js·React, Zod, Vitest, Playwright, 의존성 검사 도구, AI SDK, KaTeX·MathLive·JSXGraph, PostgreSQL·Drizzle이다. 라이브러리는 실제 기능 도입 시 평가한다. 상태 관리나 수학 시각화 SDK가 엔진의 필수 의존성이 되지 않게 한다. 모델 키는 서버에만 두고 실학생 정보나 비밀값을 테스트 fixture와 로그에 남기지 않는다.

## 13. 첫 세션 보고서

**이번에는 아래 보고서만 작성하고 멈춘다.** 기존 프로젝트가 비어 있다면 1번에서 그 사실을 한 번 밝히고 나머지는 신규 설계 기준으로 제안한다.

1. **현재 상태** — 실제 경로와 파일, Git 이력, 기존 문서와 구현의 차이, 미검증 항목.
2. **결정 정리** — 유지·변경·폐기·보류할 항목과 근거. 채팅 제작과 학생용 조작의 차이.
3. **구조도** — 앱과 npm 패키지의 의존성 그래프 및 채팅 요청부터 검증·배포·학생 실행까지의 데이터 흐름을 별도의 Mermaid로 표시.
4. **패키지 설계표** — 책임, 공개 API, 직접 의존성, Node/브라우저/서버 지원, 독립 빌드·테스트 방법, 지금 분리할 이유 또는 나중에 분리할 조건.
5. **데이터와 계약** — 예시 수업 한 개, 부분 수정 전후 차이, 플러그인 등록과 실패 처리, Headless 실행, 버전 호환과 권한 경계.
6. **검증 계획** — 첫 실행 시나리오, 모의 모델과 실제 모델의 구분, 패키지 소비자 테스트와 브라우저 검증, 과도한 모듈 분리의 비용.
7. **다음 단계** — 가장 작은 구현 단위와 완료 조건. 결정이 꼭 필요한 사항만 대안·추천·영향을 붙여 제시한다. 이미 확정한 채팅 전용 제작, 패키지화, 플러그인, Headless 실행을 다시 승인받지 않는다.

### 다음 세션으로 넘길 기록

구현이 승인된 이후에는 이 파일을 설계 기준으로 두고, 저장소의 실제 상태와 검증 결과는 docs/PROJECT_STATUS.md에 기록한다. 패키지 경계는 docs/architecture/PACKAGES.md, 변경 결정은 docs/adr/에 남길 수 있다. 실제 생성한 경로만 후속 프롬프트에 인용한다. 요구사항과 구현 사실을 한 문서에서 중복 관리하지 않는다.
