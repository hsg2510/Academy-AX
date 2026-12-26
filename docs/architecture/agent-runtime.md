# Academy-AX 자율 실행 설계와 구현 순서

2026-12-26 · 구현 전 조사 · 대상은 개발자·기획자·디자이너 각 한 명과 Hermes 5개 역할이 참여하는 단일 Slack 채널이다. 이 설계가 이전 운영 문서의 600자 답변, 고정 문맥, 웹 검색 금지 설명을 대체한다.

## 1. 조사와 선택 근거

### 실행 경계

[Anthropic의 Claude Code 격리 사례](https://www.anthropic.com/engineering/claude-code-sandboxing)는 파일과 네트워크를 함께 제한하고 하위 프로세스에도 적용한다. [OpenAI의 간접 지시 방어 사례](https://openai.com/index/designing-agents-to-resist-prompt-injection/)를 고려하면 웹페이지, 첨부파일과 과거 답변에서 읽은 문장은 권한 근거로 쓰면 안 된다. 채널 검증, 발신자, 폴더 범위, 외부 전송은 모델 밖의 프로그램이 결정한다. 웹 자료에 도구 호출 지시가 있어도 개인 파일 읽기나 채널 변경 권한을 줄 수 없다.

이 Mac은 Apple Silicon, 메모리 16GB, Docker Desktop의 Linux ARM64 엔진을 사용한다. 같은 계정에서 HOME만 바꾸면 절대경로와 소켓 접근이 남는다. 역할마다 상시 가상 머신을 두면 유휴 자원이 크다. [Docker의 run 옵션](https://docs.docker.com/reference/cli/docker/container/run/), [none 네트워크](https://docs.docker.com/engine/network/drivers/none/), [seccomp](https://docs.docker.com/engine/security/seccomp/), [자원 제한](https://docs.docker.com/engine/containers/resource_constraints/)을 바탕으로 작업별 폐기 컨테이너를 선택한다.

자유 명령은 비루트 사용자, 읽기 전용 루트, 임시 작업 공간, 외부 통신 금지, capability 제거, 새 권한 획득 금지, 프로세스·시간·메모리·출력 제한을 적용한다. Docker 소켓과 호스트 파일 시스템을 마운트하지 않는다. 셸 명령은 컨테이너 안에서만 해석한다. 실행기가 중단되면 명령 실행을 보류한다. 실제 저장소에는 사람이 검토한 변경만 반영한다. 이미지와 Docker Desktop의 보안 업데이트는 별도 운영 책임이다.

### 도구와 실행 주체

[Codex 설정](https://developers.openai.com/codex/config-basic/)과 [승인 범위](https://developers.openai.com/codex/config-reference/)에서 shell_tool은 명령 노출, unified_exec는 지속 실행, apps는 연결 앱 사용, web_search는 검색 방식을 제어한다. 모두 켜는 것만으로는 프로젝트별 경계가 생기지 않는다. 비밀을 가진 모델 호출과 자유 코드를 서로 다른 프로세스로 분리한다. 도구를 쓰는 업무, 단순 대화, 공개 웹 검색, 라우팅과 색인 생성을 구분한다. 도구 사용은 역할별 정책을 통과한 실행 요청으로만 허용한다. 일반적인 개인 커넥터는 기본 거부하고 고정 GitHub 저장소와 명시적 Figma 등록본, 해당 채널의 팀 자료만 제공한다. 별도 관리자 승인 없이 앱 연결, 외부 메시지, push, merge는 불가능하다.

모델 제공자 CLI의 내장 실행을 사용할 경우 전용 임시 경로의 읽기만 허용하는 제한 프로필을 검증한다. 이 방식이 제대로 적용되지 않으면 해당 기능은 차단하고 격리 컨테이너 실행 도구로 한정한다. 일반 인터넷 브라우징은 개인 브라우저 세션과 분리한다. 외부 도구가 켜지는 단계에 팀 전체 문맥이나 인증값을 넘기지 않는다.

### 실행과 문맥

[Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)는 미리 정한 절차와 모델이 다음 단계를 고르는 루프의 비용 차이를 다룬다. 인사나 단순 질문은 한 번에 처리한다. 업무는 의도 분류 → 필요한 자료 수집 → 도구 실행 → 관찰 → 검토 → 답변으로 이어진다. 역할 위임은 한 단계로 제한하고 동일 작업을 무한 반복하지 않는다. 일반 대화에서 장기 작업으로 전환하는 시점에 저널에 저장한다. 결과 전송은 원 스레드로 고정하고 완료 상태를 커밋한 뒤 한 번만 시도한다.

[Context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)은 자료 위치를 보존하고 실제로 필요한 시점에 읽는 방법을 제시한다. [Lost in the Middle](https://arxiv.org/abs/2307.03172)의 위치 민감성도 고려한다. 기존 여섯 고정 구간을 역할·질문별 공용 예산으로 바꾸고 같은 스레드, 최신 결정, 검색 근거와 자료 식별자를 제공한다. 이후 모델이 직접 재검색하거나 원문을 연속으로 읽는다. 상한은 전체 작업 비용에 두고 문서·스레드별 고정 절단에 의존하지 않는다. 장문을 넣어 중간·끝 근거와 반려 문서 차단을 확인한다.

### 제공자와 사용 권한

[Claude 모델](https://platform.claude.com/docs/en/about-claude/models/overview), [effort](https://platform.claude.com/docs/en/build-with-claude/effort), [Claude Code CLI](https://code.claude.com/docs/en/cli-reference) 및 [인증 조건](https://code.claude.com/docs/en/legal-and-compliance)을 대조했다. 이 Mac의 Claude Code 2.1.341은 신규 모델명 인식 경고를 냈지만 실제 무해한 호출에서 claude-opus-5-6 사용 내역과 성공 응답을 받았다. --effort high로 명시한다. 사용자 본인의 공식 Claude Code 로그인만 사용하고 인증 파일을 복제하지 않는다. 본인 요청의 Engineering 역할만 Max 경로로 보내고 다른 사용자의 작업은 기존 Codex 경로에 둔다. 제3자의 요청을 개인 Max로 중계하지 않는다. 팀 전체를 전환하려면 별도 승인된 Anthropic API 인증이 필요하다. 모델 오류를 숨기기 위한 임의 대체는 하지 않는다.

### 결과물

[Slack Python SDK](https://docs.slack.dev/tools/python-slack-sdk/web/)와 [업로드 완료 API](https://docs.slack.dev/reference/methods/files.completeUploadExternal/)는 원 스레드의 부모 시각을 사용한다. 비서 앱만 files:write를 갖고 역할 봇은 기존 답변만 발송한다. 읽을 수 있는 요약과 전체 파일을 구분한다. 로컬 파일 이름은 서비스가 생성한다. HTML에는 임의 스크립트·원격 임베드를 허용하지 않는다. PDF는 로컬에서 렌더링한다. 전송 오류는 확인 대상으로 남기고 불명확한 발송을 자동으로 반복하지 않는다.

## 2. 권한 행렬

| 작업                                  | 비서      | 기획      | UX        | 개발                   | 조사      |
| ------------------------------------- | --------- | --------- | --------- | ---------------------- | --------- |
| 팀 검색, 추가 원문 탐색, 지정 앱 읽기 | 허용      | 허용      | 허용      | 허용                   | 허용      |
| 공개 검색과 페이지 열람               | 공개 요청 | 공개 요청 | 공개 요청 | 공개 요청              | 공개 요청 |
| 격리 명령·분석과 산출물               | 허용      | 허용      | 허용      | 허용                   | 허용      |
| 프로젝트 소스 변경안 작성             | 거부      | 거부      | 거부      | 격리 사본              | 거부      |
| 작업 결과 파일 전송                   | 원 스레드 | 비서 경유 | 비서 경유 | 비서 경유              | 비서 경유 |
| 개인 파일·계정·다른 채널·호스트 셸    | 거부      | 거부      | 거부      | 거부                   | 거부      |
| 원격 저장소 변경·배포                 | 거부      | 거부      | 거부      | 사람 검토 및 별도 적용 | 거부      |

## 3. 구현 계약과 배포 조건

1. team/sandbox가 실행 환경을 소유한다. Sandbox(role,repo) 컨텍스트 매니저의 run(command) → str, patch() → str로 제한한다. 같은 작업의 명령은 상태를 이어간다. 변경안에는 팀 개발 소스만 포함하고 호스트는 변경하지 않는다. Docker가 꺼졌거나 이미지가 없으면 명시적으로 실패한다.
2. team/attention의 Context(brain,message,role)가 initial() → str, search(query) → str, read(key,offset) → str, app(name,query) → str을 제공한다. 유효한 범위의 원문만 선택하고 다른 채널, 미래, 검토 제외 자료를 막는다. name은 github 또는 figma다.
3. team/deliverables의 render(folder,key,title,body,formats,patch) → list[Path]가 작업별 Markdown, HTML, PDF와 변경안을 생성한다. upload(client,message,paths)는 Slack 범위를 재확인한다. folder는 채널 디렉터리이며 출력은 outputs 하위다.
4. team 실행 계층에서 위 계약을 연결한다. 실행 도구 목록과 예산, 제공자 선택, 기록, 실패 처리와 Slack 재시작은 이 계층에서 관리한다. 모델은 입력 데이터로 명령 권한을 확장할 수 없다.
5. 인수 조건마다 실패 테스트부터 만든다. 실제 Docker, CLI, 장문 검색, 위임, PDF 파일 생성 및 Slack 모의 전송을 검증한다. 개인 자료로 격리 시험을 하지 않는다. 운영 채널에 시험 메시지를 올리지 않는다. 대기 작업을 확인하고 교체 전 백업한다. 실패하면 신규 실행을 끄고 기존 저널과 백업을 유지한다.

## 4. 구현 후 판정과 운영 한계

2026-12-26 이 Mac에서 시험했다. Codex 내장 셸의 제한 프로필은 기본 상태에서 실행 파일 접근이 거부됐다. 실행 파일 읽기 예외를 준 실험은 도구 실행을 입증할 명령 이벤트가 없었다. 팀이 쓰는 모델 프로세스에서 호스트 명령을 여는 선택은 보류했다. 따라서 Codex CLI 자체의 세 스위치는 꺼져 있다. 팀 실행기의 실제 도구 구성은 다음과 같다.

| 기능                  | 실제 동작                                                                                                                                                                                                      |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 명령 실행과 연속 상태 | Hermes academy_ax 도구의 shell 요청을 Docker에서 실행하고 같은 역할·작업 동안 임시 파일을 유지한다. 별도 명령은 별도 셸이므로 환경 변수나 현재 디렉터리 변경을 이어받지 않는다.                                |
| 앱                    | app 요청은 고정된 GitHub 프로젝트와 등록된 Figma 자료만 허용한다. 개인 커넥터를 가져오지 않는다.                                                                                                               |
| 인터넷                | web 요청은 별도 Codex live 단계에서 원 요청과 연결된 Slack 원문을 보고 조사한다. open은 웹 도구에 실제 열기 기록이 있는 주소만 사용한다. 로그인 브라우저나 사용자 쿠키를 쓰지 않는다.                          |
| 모델                  | Codex는 Hermes의 등록 도구 호출을 검증해 실행 관리자에게 넘긴다. Claude Code는 같은 형식의 요청을 관리자에게 직접 넘긴다. 실행 결과는 다음 단계에 포함한다. 색인·분류·검토 중에는 도구 실행을 허용하지 않는다. |

- Claude Code 실제 응답의 modelUsage에서 claude-opus-5-6을 확인했다. high는 호출 옵션으로 지정하며 응답이 별도로 보고한 측정치는 아니다. CLI의 모델명 인식 경고가 있어 로그인 종류와 응답 모델의 일치 여부를 매번 검사한다.
- 격리 사본에서 Opus가 Python 소스와 테스트를 작성·실행하고 PDF와 패치를 만들었다. 원본 파일은 생성되지 않았다. 두 모델이 별도 컨테이너에서 제곱합을 실행해 같은 값을 반환했다.
- 실제 공개 검색을 포함한 SQLite WAL 및 PostgreSQL MVCC 비교 요청에서 HTML 태그가 인용 검사를 방해했다. 출력 형식과 검토 본문을 분리하고 회귀 테스트를 추가했다. 재실행에서 검증된 근거를 포함한 본문 4,644자와 HTML 11,897바이트를 만들었다.
- 비서만 Slack files:write 범위를 추가하고 토큰의 실제 권한을 대조했다. 파일 전송은 임시 채널 데이터와 오프라인 SDK 요청으로 검사했다. 운영 Slack에 시험 메시지나 파일을 발송하지 않았다.
- 현재 소스에 프로젝트 패키지가 설치된 별도 Linux 이미지는 없다. 격리 명령은 Python과 Node 및 제공하는 표준 라이브러리에 한정한다. Docker나 모델 로그인에 문제가 생기면 해당 실행을 중단한다. 운영 절차는 [팀 안내](../../team/README.md)에 있다.

## 5. Slack 참조와 조사 처리 변경

기존에는 URL과 Slack 멘션이 들어오면 질문 자체가 공개 키워드 점검을 통과하지 못했다. 새 경로는 요청과 참조 원문을 웹 도구를 사용할 수 있는 모델에 전달한다. 내용 검사, 사전 검색어 승인 및 인용 형식에 따른 일괄 거부를 없앴다. 웹 실행의 범위, 원본 접근 권한, 사용자가 직접 명시한 검색 제외 지시, 발송 대상, 실행 예산은 계속 별도 관리한다. 팀 원문에 대한 키워드 자동 가림은 제공하지 않는다. [조사 운영 안내](../../team/inquiry/README.md)에 전달 범위와 검증 방법을 기록했다.
