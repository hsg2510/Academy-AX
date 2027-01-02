# ADE 개발 완료와 코드 지도

QA와 버그 재검증을 마친 뒤 저장소 루트에서 `python3 -B scripts/code-map/finish.py`를 실행한다. 품질 검사, 단위 테스트, 브라우저 회귀 테스트, `pnpm ade qa check` 순으로 실행한다. QA 판정이 ready이고 검사한 입력이 그대로일 때만 마지막 단계에서 기능 정의와 [HTML 지도](../../docs/code-map.html)를 함께 갱신한다. QA 실행과 버그 재현은 개발 절차에서 별도로 수행한다. `qa check`만 실행해도 AI가 호출되지는 않는다.

지도는 오프라인 HTML 한 파일이다. 열어 둔 탭은 수동으로 새로고침하면 선택한 함수 위치를 복원한다. 개발 중 파일 저장은 지도나 AI 해설을 변경하지 않는다. Python 코드와 테스트, 역할 문서, 설정과 스킬이 내장되므로 내부 소스와 같은 범위에서 공유한다.

## 변경이 반영되는 범위

- team 아래 Python 파일, 역할별 문서와 공통 정책, config.yaml, ax-work 스킬, docs/specs의 인수 조건 제목과 기능 정의 세 파일을 읽는다.
- 파일 내용, 함수 위치, 검색 색인, 프로젝트 내부 import, 파일 내부와 모듈 사이의 직접 호출 후보를 재계산한다. 호출 후보는 함수명, self·cls 메서드 이름, 모듈 최상위에서 import한 이름과 별칭을 대조한 결과다. 동적 호출이나 이름 가리기를 모두 구분할 수는 없다.
- **단계별 설명**은 Python 문법 트리에서 입력, 분기별 동작, 반환식, 일부 상태 변경과 예외 처리를 읽어 매번 다시 쓴다. 요약은 주요 구문을 발췌한다. 상단의 업무 단계 이름과 호출 트리의 인계 조건은 설계 기준이다. 이전 설명은 ‘작성 당시 설계 설명’에 따로 둔다. 실제 실행 순서나 업무 의도를 보증하지 않으므로 단계 제목을 눌러 원문을 확인한다.
- **세부 업무**를 선택하면 기존 트리에서 초록색으로 연결한 단계를 열고, 오른쪽에서 같은 목적의 함수 사이를 이동한다. 예를 들어 Hermes 대화와 도구 → 대화 메시지 송수신에서 session.send와 session.receive를 비교한다. ‘직접 호출’은 부모가 자식을 호출하는 후보, ‘호출자’는 반대 방향, ‘업무 연관’은 호출을 확인하지 못했지만 업무상 함께 보는 단계다.
- 새 공개 함수와 메서드는 flows.py의 세부 책임·모듈 규칙과 기존 단계의 호출 관계를 기준으로 연결한다. 명세와 테스트는 추측해 추가하지 않는다. 기존 흐름과 연결 근거가 없는 경우 **자동 발견**에 독립 흐름으로 두고 서로 호출하는 공개 진입점은 상위 호출자를 중심으로 묶는다. 테스트·스모크 파일과 중첩 함수는 독립 기능에서 제외한다. 기존 함수 안에 추가한 분기는 단계 설명에 반영한다.
- 기획한 업무 흐름과 명세·테스트를 연결할 때는 core.json, knowledge.json, special.json을 사용한다. 각 노드는 부모 인덱스(루트는 -1), 팀 모듈의 심볼, 기능명, 설계 설명과 선택적인 분기 조건 순이다.
- 수동 생성과 완료 단계 모두 현재 로컬 파일을 기준으로 한다. 수동 생성에서는 없는 함수·테스트·명세·역할 문서를 ‘연결 검토 필요’에 표시한다. 남은 단계는 유지하고 부모가 사라진 단계는 미연결로 표시한다. 유효한 단계가 없는 흐름은 지도에서 제외한다. 문법 오류 등으로 지도를 만들 수 없으면 마지막 정상본을 유지한다. 입력을 고친 후 다시 실행한다. 완료 단계는 이전 HTML 또는 HEAD에서 삭제 근거를 확인할 수 없는 참조를 만나면 중단한다. 자동 연결한 테스트는 매번 호출 관계를 재검사하고, 명세가 미지정이면 연결된 테스트에서 확인한 유일한 인수 조건 ID를 채운다. `--check`는 생성 결과가 최신인지 확인하고, `--check-refs`는 미해결 참조가 하나라도 있으면 실패한다. 두 검사는 지도를 덮어쓰지 않는다.

## 변경 전후와 영향 확인

상단에서 비교 기준을 선택한다. ‘Git HEAD’는 지도 생성 당시 커밋부터 작업 폴더까지의 누적 변경으로, 스테이징한 변경과 새 파일도 포함한다. ‘직전 생성’은 마지막으로 생성한 서로 다른 구현 두 개를 비교한다. 처음에는 직전 버전이 없어 Git 기준만 보인다. Git 기준 옆의 8자리는 비교 대상 파일 내용의 지문이다.

커밋 후에도 저장된 비교는 생성 시점의 기록으로 남는다. `--check`는 먼저 전체 HTML을 대조한다. 저장본이 현재 커밋의 지도와 같으면 로컬 이력이나 해설 캐시가 없는 사본에서도 생성 당시의 비교와 해설을 이용해 다시 대조할 수 있다. 현재 소스, 연결, 해설 입력, 템플릿과 빌드 ID는 계속 검증한다. 최신 커밋 기준으로 비교를 갱신하려면 생성 명령을 다시 실행한다.

- 기능 목록과 트리에서 추가, 수정, 영향 후보를 표시한다. 삭제된 함수와 트리에 없는 변경은 **변경 보기**에서 이름이나 관련 기능으로 찾는다. 숫자는 함수·클래스·모듈 상단 정의·역할 자료 단위다. 직접 변경된 기능에 영향 후보인 단계도 있을 수 있다.
- 상세 화면은 전후에 각각 달라진 주요 구문과 기능별 AI 해설을 보여준다. 아래 경로는 호출자에서 변경된 구현으로 향한다. 명시적 호출과 같은 모듈의 상수 참조를 추적하며 이전 버전에만 있는 경로를 구분한다. 동적 호출과 실행 시 영향은 원문과 관련 테스트로 확인한다.
- 지도용 구현 비교는 테스트·스모크 파일과 단순 줄 이동, 서식, 주석 변경을 제외한다. 마지막 두 구현의 지문과 구조 정보는 커밋 대상에서 제외된 `.ade/code-map-history.json`에 저장한다. AI 응답, 화면 변경, 구문 오류만으로는 이전 구현을 교체하지 않는다. Git을 사용할 수 없는 사본도 두 번째 구현부터 직전 생성 비교가 가능하다.
- AI 변경 해설에는 전후의 구조 차이, 관련 업무명과 호출 경로를 사용한다. 문자열 본문은 제외하므로 문자열만 바뀐 경우 의미를 구분하기 어렵다. 영향은 정적 분석 기반의 검토 후보이며 실제 장애나 회귀를 확정하지 않는다.

## AI 해설과 정적 분석

완료 단계는 기존 정의와 현재 호출 트리, Git HEAD와의 구조 차이, 관련 테스트와 명세를 분석한다. 연결 근거가 있는 함수는 기존 흐름의 세부 업무로 묶는다. 독립 진입점은 AI가 이름과 분류를 정하고 생성기가 실제 심볼과 호출 근거를 연결한다. 같은 범위에서 본문이 일치하며 후보가 유일한 이름 변경은 기존 기능 ID를 유지한다. 애매한 변경은 삭제와 추가로 표시될 수 있다. AI가 쓴 업무 요약과 자동 연결 근거를 core.json, knowledge.json, special.json에 반영한다. 코드와 참조, 결과물의 재현 여부를 검사하며 AI 해석의 정확성은 원문과 테스트로 확인한다.

- [공통 공급자 설정](../../README.md#ai-공급자)에 따라 `.ade/config.json`에 고정한 ADE로 Claude 또는 Codex에 요청한다. [연결 코드](ade.ts)는 공식 실행기 `.ade/ade.mjs`로 설치본(기본 위치 `~/.ade/runtime`)의 버전과 해시를 대조한 뒤 불러온다. 지도 요청 중에는 ADE를 설치하거나 복구하지 않는다. 설치본이 없거나 고정값과 다르면 중단하므로 `node .ade/ade.mjs --version`으로 준비한 뒤 다시 실행한다. 설치본 루트의 공개 SDK `askStructured`를 사용하고, SDK 오류가 나면 다른 경로로 다시 요청하지 않는다. 1.1.0처럼 이 SDK가 없는 배포본이면 요청 전에 중단한다. ADE 버전을 올릴 때는 `pnpm vitest run tests/ade-sdk.test.ts tests/provider-map.test.ts`로 SDK 계약, 캐시와 게시 검증을 확인한다. 공통 지도와 달리 Python의 호출 관계와 변경 내역을 함께 표시하므로 완료 단계에서는 이 프로젝트의 `finish.py`를 실행한다. 선택한 공급자에 보내는 자료는 기능·단계 이름, 인수 조건 ID와 제목, 테스트 심볼과 호출 이름, 연결 종류, 비교 연산과 일부 작은 정수·참거짓 값, 예외 유형이다. Python 원문, 주석, 문자열 리터럴, 역할 문서 원문은 프롬프트에 넣지 않는다. 네트워크 연결과 선택한 공급자의 사용량이 필요하다.
- 기능별 소스, 설정, 호출 가능한 미등록 보조 함수와 분석 결과의 지문을 대조한다. 응답은 사용자별 Application Support의 Academy-AX/code-map 아래에 저장한다. 다른 버전의 응답은 현재 지도에 섞지 않는다. 실패하면 완료 단계가 중단된다. 입력을 수정하거나 인증과 연결을 확인한 뒤 다시 실행한다. 성공한 해설은 다시 사용할 수 있다.
- 수동 생성과 검사는 기존 해설만 읽는다. 해설이 없으면 정적 분석을 보여준다. Hermes 설치나 가상환경은 필요 없다.

| 작업                | 저장소 루트에서 실행할 명령                         |
| ------------------- | --------------------------------------------------- |
| 개발 완료와 AI 갱신 | `python3 -B scripts/code-map/finish.py`             |
| 수동 생성           | `python3 -B scripts/code-map/build.py`              |
| 원문과 대조         | `python3 -B scripts/code-map/build.py --check`      |
| 참조 무결성 검사    | `python3 -B scripts/code-map/build.py --check-refs` |
| 브라우저 검증       | `pnpm e2e -g AX-CODE`                               |

화면의 버전은 소스와 설정, 인수 조건 제목을 정렬해 계산한 SHA-256의 앞 8자리다.

## 격리 환경의 승인본

로컬 자동 갱신은 승인 기록을 바꾸지 않는다. Engineering 사본은 [검증 코드](../../team/sandbox/code_map.py)가 해시를 대조한 reviewed.zip의 지도와 기능 정의를 사용한다. 승인된 HTML에서 원문을 추출해 별도 해시까지 검증하며 중복 사본을 저장하지 않는다. 최신 팀 구현과 테스트는 기존 격리 정책에 맞춰 별도로 복사한다.

승인본 교체 시에만 아래 절차를 사용한다. 먼저 변경된 소스와 설정에 인증 정보와 개인 자료가 없는지, 변경된 기능 정의와 검증 결과가 올바른지 검토한다. 일반 개발에는 이 절차가 필요 없다.

```sh
python3 -B scripts/code-map/build.py --check
python3 -B scripts/code-map/build.py --check-refs
python3 -B - <<'PY'
import hashlib, json, sys, zipfile
sys.path.insert(0, "scripts/code-map")
import build
page = build.TARGET.read_bytes()
if page != build.build(strict=True).encode():
    raise SystemExit("화면을 검토한 뒤 다시 실행하세요.")
version = build.version(build.local_source())
archive = build.HERE / "reviewed.zip"
with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as bundle:
    bundle.writestr("docs/code-map.html", page)
    for name in ("template.html", "core.json", "knowledge.json", "special.json"):
        bundle.write(build.HERE / name, "scripts/code-map/" + name)
def save(path, data):
    path.write_text(json.dumps(data, indent=4) + "\n")
(build.HERE / "revision").write_text(version + "\n")
save(build.HERE / "sandbox.json", dict(revision=version, sha256=version))
save(build.ROOT / "team/sandbox/map-pins.json", dict(
    revision=version, html=hashlib.sha256(page).hexdigest(),
    archive=hashlib.sha256(archive.read_bytes()).hexdigest()))
PY
pnpm test
python3 -B -m unittest team.sandbox.smoke.ProjectQA
```
