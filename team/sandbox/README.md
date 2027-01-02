# AX 팀 명령 격리

`Sandbox(role, repo)`는 Slack 업무 한 건과 역할 하나에만 쓰는 임시 컨테이너다. 호출자는 서비스 설정에서 읽은 팀 저장소 경로와 확정된 역할을 넘긴다. 사용자가 경로, 이미지, Docker 옵션, 호스트 명령을 지정할 수 있는 인터페이스는 제공하지 않는다.

## 설치와 확인

이 Mac의 Docker Desktop을 실행하고 저장소 루트에서 다음을 실행한다. 설치 시 공식 이미지와 패키지를 가져오므로 Docker 빌드에서도 사내 npm과 인터넷에 연결할 수 있어야 한다. package.json과 잠금 파일, .ade의 실행기·설정·잠금 파일이 커밋된 뒤 이미지를 다시 만든다. 빌드 때 고정 버전을 설치하고 작업 중에는 읽기 전용 런타임을 사용한다. 테스트에는 임시 자료와 저장소 소스만 사용하며 Slack으로 전송하지 않는다.

```sh
pnpm setup:ade
./team/sandbox/setup --build-only
./team/sandbox/setup
python3 -B -m unittest -v team.sandbox.test_sandbox team.sandbox.test_project team.sandbox.smoke
```

ADE를 준비한 뒤 `--build-only`로 이미지 ID만 확인할 수 있다. 인자 없이 설치하면 빌드한 이미지 ID를 `~/.local/share/academy-ax/sandbox.image`에 저장한다. 이때부터 새 작업이 새 이미지를 쓴다. 기존 이미지에서도 Python과 Node 기본 명령은 작동한다.

빌더에 전달하는 자료는 Dockerfile, HEAD의 package.json과 pnpm-lock.yaml, 같은 커밋의 .ade/ade.mjs, .ade/config.json, .ade/ade.lock.json이다. 두 공식 이미지에 Python 3.13, Node 24, Git, pnpm과 프로젝트 및 ADE 의존성을 준비한다. 설치 단계에서 잠금 파일을 고정하고 패키지 설치 스크립트를 차단한다. 실행 중에는 로컬 이미지 ID만 사용한다. 프로젝트의 두 패키지 파일이 이미지와 다르면 준비를 중단하므로 변경을 확정한 뒤 다시 빌드해야 한다. 격리 실패 시 호스트에서 대신 실행하지 않는다.

## 사용 예

```python
from team.sandbox import Sandbox
from team.settings import REPO

with Sandbox("engineering", REPO) as box:
    result = box.run("python -c 'print(6*7)'")
    proposal = box.patch()
```

각 명령은 `/work/repo`에서 새 셸로 시작한다. 같은 컨테이너에서 파일은 유지되고 셸 변수와 현재 디렉터리는 초기화된다. 모든 역할이 `/tmp`에서 계산할 수 있고 Engineering만 소스 복사본을 수정한다. 결과의 첫 줄은 `exit=N`이고 나머지는 표준 출력과 표준 오류다. 실패한 명령을 성공한 검사로 보고하지 않는다. 컨테이너 시작이나 검사에 실패하면 예외가 발생한다. 출력 초과와 시간 초과는 실행을 중단하고 컨테이너를 폐기한다. 정상 종료도 폐기하며 서비스가 갑자기 중단되더라도 컨테이너는 생성 시점부터 모든 역할에서 최대 60분 이내에 종료된다.

새 이미지에서 Engineering은 다음 검사를 한 명령씩 실행할 수 있다. ESLint는 메모리 예산 안에서 실행하도록 Node로 직접 호출한다. Git 이력, 브라우저, macOS 도구, 실제 Hermes 환경은 제공하지 않는다. 전체 ADE 검사와 코드 지도 재생성 비교는 격리 사본에서도 진행한다. 브라우저 E2E와 실제 서비스 연동 검증은 호스트에서 진행한다.

```sh
pnpm typecheck
node --max-old-space-size=304 node_modules/eslint/bin/eslint.js . --max-warnings=0
pnpm format:check
pnpm test
pnpm ade qa check
```

## 경계와 예산

- Docker Desktop의 로컬 소켓을 호스트 실행기에서만 사용한다. 호스트 경로, 소켓, 계정 환경변수를 전달하지 않는다. 외부 네트워크와 Linux capability를 제거하고 기본 seccomp, 비루트 UID, 읽기 전용 루트, 새 권한 획득 차단을 적용한다.
- CPU 1개, 메모리 384 MiB, 프로세스 64개, 프로세스별 파일 디스크립터 256개, `/tmp`와 `/work` 각각 32 MiB를 허용한다. 명령별 입력 16,000바이트, 출력 24 KiB, 실행 20초까지 허용한다.
- 공통으로 `src`, `app`, `packages`, `tests`에서 허용된 UTF-8 소스를 복사한다. Engineering에는 [source.py](source.py)에 명시한 `team` 모듈과 테스트를 추가한다. 검증용으로 역할 지침, 스킬, 명세, 설계 템플릿과 프로젝트 검사 설정도 선별해 전달한다. 검증 자료는 복사본에서 변경해도 패치에 포함되지 않는다.
- 링크, 의존성·생성 디렉터리와 흔한 비밀 패턴은 제외한다. 숨김 파일은 명시한 검사 설정만, 실행 파일은 `scripts/team`의 텍스트만 허용한다. 일반 파일당 128 KiB, 총 2 MiB, 최대 300개까지 허용한다. 이 검사는 모든 비밀을 식별할 수 없다. 허용 폴더에는 팀이 공유해도 되는 소스만 두고 인증값을 저장하지 않는다.
- 격리 사본의 코드 지도는 [승인된 묶음](../../scripts/code-map/reviewed.zip)에서 가져온다. 호스트에서 ZIP 전체의 SHA-256을 [승인 기록](map-pins.json)과 먼저 대조한 뒤 HTML, 템플릿, 기능 정의 세 파일만 읽는다. HTML과 그 안의 참조 소스도 각각 해시를 확인한다. ZIP, 개별 항목, 참조 소스는 각각 768 KiB 이하로 제한한다. 승인본이 없거나 변조되면 작업을 시작하지 않는다.
- 자동 갱신하는 로컬 지도는 격리 사본에 반영되지 않는다. Engineering 사본에는 검증한 자료만 총량에 합산해 전달한다. ZIP과 Git 이력은 전달하지 않는다. `/work/repo` 안에서는 제공받은 HTML과 참조 소스를 다시 검증한다. 승인본 교체는 [갱신 절차](../../scripts/code-map/README.md)를 따른다.
- 변경안은 호스트가 다시 경로와 내용을 검증한 뒤 생성한다. 변경 파일의 이전·이후 합계 8,000줄, 패치 128 KiB까지 허용한다. 허용 범위 밖의 파일은 변경안에 포함되지 않는다. 실제 저장소에 적용하거나 배포하지 않는다. 적용 전 사람이 새 파일, 삭제, 의존성과 동작을 검토해야 한다.
- 격리 범위는 모델이 요청한 셸 명령이다. 웹 검색, 모델 호출, 결과 업로드는 별도의 서비스 권한 정책을 따른다. 같은 작업에서 얻은 셸 출력도 신뢰하지 않는다. 컨테이너는 Docker 엔진 및 Linux 커널을 신뢰하므로 Docker Desktop을 최신 상태로 관리한다.
