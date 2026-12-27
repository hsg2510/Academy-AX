# Academy-AX 팀 운영

AX-Academy의 [all-ax-academy](https://ax-academy.slack.com/archives/C0CTCHE6XRD) 한 곳에서 운영한다. 비서가 사람의 일반 메시지와 스레드 답글을 읽고 필요한 담당자를 최대 두 명 고른다. 직접 멘션한 경우 지정한 담당자가 답한다. 봇끼리 재호출하지 않는다.

| 봇             | 맡은 일                              | 예시                                                  |
| -------------- | ------------------------------------ | ----------------------------------------------------- |
| AX Secretary   | 진행, 결정의 근거, 미결 과제         | 지난번 레벨테스트 논의에서 결정된 게 뭐야?            |
| AX Product     | 요구사항, 우선순위, 인수 조건        | 원장 인터뷰에서 확인할 가설을 세 개만 뽑아줘          |
| AX UX          | 사용자 여정, 상태와 복구             | 상담용 결과지를 공유하는 흐름에서 놓친 상태가 있어?   |
| AX Engineering | 시스템 영향, 구현과 회귀 테스트 제안 | 진단 결과를 다시 계산할 때 어떤 데이터를 보존해야 해? |
| AX Research    | 공개 웹 조사, 근거 비교와 검증 계획  | 문제은행 수급 방안의 가정과 근거를 분리해줘           |

## 자율 실행

[조사와 설계](../docs/architecture/agent-runtime.md) · [인수 조건](../docs/specs/agent-runtime.md) · [격리 실행](sandbox/README.md) · [동적 문맥](attention/README.md) · [보고서와 파일 전송](deliverables/README.md)

Slack에서 아래처럼 실제 봇을 멘션한다. 짧은 문의는 바로 답하고 복잡한 작업은 대기열에서 한 번에 한 건씩 처리한다. 자료를 찾고 도구 결과를 확인한 뒤 별도 모델 호출에서 검토한다. 추가 질문은 같은 스레드에 남긴다. 조사할 공개 주제를 앞에서 본인이 지정했다면 “이대로 리서치 진행해서 보고서를 HTML 파일로 작성해줘”처럼 이어갈 수 있다.

| 요청 예시                                                                                       | 처리                                                 |
| ----------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| @AX Research 국내 수학학원 진단평가 서비스의 공개 가격을 비교해줘. HTML과 PDF 보고서로 작성해줘 | 공개 조사와 인용 확인을 거쳐 비서가 원 스레드에 첨부 |
| @AX Secretary 외부 검색 금지. 이번 주 결정과 보류 사항을 근거별로 분석해줘                      | 팀 기록과 위키 등 내부 근거로 검토                   |
| @AX Engineering 격리 사본의 src/score.py에 평균 함수를 구현하고 Python 테스트를 실행해줘        | 허용된 소스 변경이 생기면 검토용 .patch 첨부         |
| @AX Product 등록 자료를 분석하고 UX에 자문해줘. 파일 없이 메시지로만                            | 자문은 한 단계까지만 수행하고 첨부하지 않음          |

- AX Secretary, Product, UX, Research 및 기본 개발 경로는 Codex `gpt-6.3-astra`의 `medium`이다. 본인 Slack ID와 일치하는 Engineering 업무와 본인 로컬 Engineering 질문만 Claude Code `claude-opus-5-6`의 `high`로 처리한다. 비서의 배정과 공개 조사 도구 자체는 Codex를 사용한다. Claude 실패 시 같은 작업을 다른 모델로 몰래 재시도하지 않는다. 다른 팀원에게 Max 구독을 중계하지 않는다.
- 설정은 저장소 밖 `~/.local/share/academy-ax/engineering.json`에 소유자 전용 권한으로 둔다. `owner`는 구독 소유자의 Slack ID, `enabled`는 불리언이다. 운영자가 전환을 끄려면 false로 설정한다. 다른 계정으로 로그인할 때는 먼저 끈다. 봇이 입력한 사용자 ID나 Slack 본문으로 이 설정을 변경할 수 없다.
- 모델의 도구 요청은 AX 전용 Hermes 도구와 실행 관리자가 처리한다. Claude Code도 같은 작업 정책을 적용한다. 호스트 Codex의 shell_tool, unified_exec, apps는 꺼 둔다. 대신 명령과 작업 상태는 Docker가, 앱은 팀 등록본 조회기가 담당한다. 웹 검색은 분리된 공개 검색 단계에서만 live다. 로그인 브라우저 조작과 외부 서비스 쓰기, push·merge·배포는 제공하지 않는다.
- 한 건의 업무에 Secretary·Product·Research는 각 20분, UX는 40분, Engineering은 60분을 쓴다. 간단한 답변과 장기 업무의 최대 시간은 같다. 여러 번 호출하거나 다른 역할에 자문해도 시간이 초기화되지 않는다. Docker 작업 공간은 모든 역할에서 최대 60분 동안 유지하며 업무가 끝나면 정리한다. 일반 모델 호출 한도는 한 번에 Codex 115초, Claude 175초다. Research가 직접 담당하는 보고서 본문 작성에는 별도로 최대 20분을 준다. 검색이나 앞선 작업에 사용한 시간을 여기에서 빼지 않는다. 프로세스 시작과 종료에는 최대 30초의 여유가 있다. 추가 도구는 최대 10회, 그중 명령은 7회, 자문 2회, 공개 조사 1회와 확인된 페이지 열람 2회까지다. 명령, 문서 변환과 정리 작업은 각자의 제한이 있어 실제 처리 시간은 더 걸릴 수 있다. 중복 도구 요청, 초과, 권한 오류에는 실행을 중단한다. 지정 명령인 `[심층조사]`는 별도 수집·검토 절차를 사용한다.
- 요청한 HTML·PDF·Markdown, 3,400자 초과 업무의 기본 Markdown 및 변경안은 채널 데이터의 `outputs/<검토 ID>/`에 보관한다. `파일 없이`를 명시하면 첨부하지 않는다. Slack 쓰기 권한은 비서만 추가로 보유한다. 파일 내용과 해시를 확인해 원 스레드로만 전송한다. 업로드 응답이 불명확하면 중복 전송을 막고 수동 확인 상태를 남긴다.
- `./scripts/team status`의 jobs, deliveries, recent_runs에서 대기열, 전송 상태와 역할별 도구 이름, 오류 종류를 확인한다. claimed는 발송 확정 전, local은 로컬 보존, posted는 답변 요청 성공, upload_uncertain과 post_uncertain은 원래 스레드에서 확인할 건이다. render_failed는 파일 생성 보류다. 상태와 별도로 각 역할의 error를 확인한다. 백업에는 검토 기록과 완성 파일이 포함된다. Docker 이미지와 인증은 재설정해야 한다.

## 팀 Hermes 설정과 검증

[실행 명세](../docs/specs/hermes-runtime.md)에서 역할 분리, 도구 제한, 실패 처리와 복원 기준을 확인할 수 있다.

- [역할별 설명과 공통 정책](roles/)은 각 역할의 SOUL.md가 된다. [설정](roles/config.yaml)과 [업무 절차](skills/ax-work/SKILL.md)도 이 저장소에서 수정한다. 팀 명령이 시작할 때 `state/roles/<역할>/.hermes`의 관리 파일을 갱신한다. 같은 내용은 다시 쓰지 않는다. 직접 고친 배포본은 다음 실행에서 덮어쓴다. 수정 후 실행 중인 업무가 끝났는지 확인하고 팀 리스너를 재시작한다.
- 여러 단계의 일반 업무마다 임시 팀 홈에서 Hermes가 대화 한 건을 열고 AX 도구 7개의 실행과 결과 전달을 잇는다. 단순 답변, 배정과 최종 검토는 도구를 열지 않는다. 도구 목록이 다르면 실행을 중단한다. Hermes의 도구 타임아웃 3,700초는 장시간 조사와 충돌하지 않도록 둔 상한이다. 실제 호출에는 위의 더 짧은 AX 시간 제한이 적용된다.
- 모델과 도구의 요청은 전용 소켓에서 JSON으로 전달한다. AX가 호출 전 권한과 횟수를 검사한다. 일반 업무의 Hermes 자식 프로세스에는 Slack, Figma, 구독 인증을 전달하지 않는다. 구독 CLI는 기존 Codex 로그인 또는 허가된 Claude 사용자 계정을 사용한다. 팀과 개인 프로세스는 같은 macOS 사용자 권한으로 실행된다.
- Slack 봇별 발송과 검토·승인 이력은 팀 저널에서 관리한다. 발송 여부가 불명확할 때 자동 재시도하지 않는다. 정기 작업은 기존 LaunchAgent 한 곳에서만 실행한다. 개인 Hermes Gateway와 별개로 운영한다.

다음 검사는 실제 Hermes와 Docker가 설치된 Mac에서 진행한다. 임시 저널과 고정 모델 응답으로 도구 호출, 코드 수정, 패치 적용 가능 여부와 중복 발송 방지를 검사한다. Slack으로 전송하지 않는다.

```sh
python3 -B -m team.smoke
python3 -B -m unittest team.hermes_smoke team.sandbox.smoke
```

## Slack에서 바로 쓰기

[6단계 설계와 조사](../docs/architecture/team-workflow.md) · [동작 명세](../docs/specs/team-workflow.md) · [누적 위키](wiki/README.md) · [공개 조사](inquiry/README.md)

| Slack에서 보내는 문구                                                                 | 동작                                                                                                           |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `@AX Research 소형 수학학원의 진단평가 도구를 심층 조사해줘`                          | 직접 멘션과 조사 요청을 인식해 공개 자료를 조사한다.                                                           |
| `[심층조사] 진단평가 서비스의 가격 정책과 과금 단위 비교`                             | 역할 분류를 거치지 않고 AX Research가 수행한다.                                                                |
| `[등록] https://example.org`                                                          | 지정한 공개 HTTPS 문서를 수집한다. 조사 업무에서는 URL도 지원한다.                                             |
| PDF 한 개를 첨부하고 `[등록]`이라고 입력                                              | 비서가 해당 채널에 공유된 파일을 등록한다. 이미 공유했다면 `[등록] F123ABC`처럼 실제 Slack 파일 ID를 사용한다. |
| `[스레드 정리]`                                                                       | 같은 스레드의 이전 대화와 AI 검토안을 종합해 검토 ID를 발급한다.                                               |
| `[공유]`                                                                              | 현재 스레드의 마지막 일반 봇 답변 묶음을 그대로 검토 후보로 제출한다.                                          |
| `[검토] 123456abcdef` 후 별도 메시지로 `[승인] 123456abcdef`                          | 실제 ID를 사용한다. 승인과 동시에 다른 역할의 검색 대상이 된다. 벡터는 다음 동기화에 추가된다.                 |
| `[반려] 123456abcdef` 또는 `[대체] 123456abcdef`                                      | 승인 전에는 반려, 승인 후에는 대체한다. 새 내용은 새 ID로 검토한다. 원문과 이력은 보존한다.                    |
| `[질문] 가격 \| 인터뷰에서 얼마를 제시할까?` 및 `[해결] 가격 \| 다음 인터뷰에서 검증` | 브리핑의 열린 질문을 같은 키로 관리한다.                                                                       |
| `[브리핑]`                                                                            | 명시적인 결정·업무, 미결 질문, 최근 논의, 검토 상태와 변경 영향 후보를 확인한다.                               |

스레드에서 멘션은 Slack의 실제 봇 계정을 선택한다. 표의 세로줄은 Slack에 그대로 입력한다. 관리 명령은 메시지 맨 앞에 두고 한 번에 하나만 보낸다. `[검토]`는 팀원이 검토했음을 표시하는 명령이다. 이 채널의 사람이라면 검토와 승인 모두 가능하고 동일인이 두 동작을 할 수 있다. 제품 결정은 별도 `[결정]`으로 남긴다. 브리핑은 추론으로 만든 진척률을 표시하지 않는다. 업무 표시에 따라 갱신되며 영향 문서와 오래된 승인 자료는 재검토 후보다. `Briefing.md`와 `Reviews/`는 자동 생성하므로 직접 수정하지 않는다.

자료와 조사는 별도 대기열에서 순서대로 실행한다. 일반 대화는 기존 수신 경로에서 계속 처리한다. 활성 서비스가 재시작되면 남은 작업을 이어가되 시작 이전 메시지에는 자동 발송하지 않는다. 보류 응답을 받으면 작업 기록의 오류 단계를 확인한다. 공개 조사에는 기존 개인 Codex 구독을 여러 번 사용한다. 실행 시간과 구독 한도에 영향을 줄 수 있다. 웹 조사 모델은 요청과 참조한 Slack 원문을 그대로 받는다. 검색어 자동 검열이나 비식별화가 없어 관련 단어가 검색 서비스에 전달될 수 있다. 일반 대화에 웹 접근을 원치 않으면 `외부 검색 금지`를 명시한다.

## 자료와 복구 운영

- 수집은 공개 정적 HTML, Markdown, 텍스트, CSV, 텍스트 PDF, 스캔 PDF와 PNG·JPEG의 한영 문자를 지원한다. 32 MiB, PDF 500쪽, 본문 50만 자 제한이 있다. 동적 로그인 페이지와 표 구조·수식·화면의 시각적 의미는 보장하지 않는다. 공유 대화는 정적 화자 표시가 있어야 한다. Slack 비서 봇만 files:read를 사용한다. 다른 채널의 파일, 비공개 주소, 인증 다운로드의 리디렉션을 거절한다.
- 채널 폴더의 intake에 원본, 추출본, 등록 시각과 해시를 보존한다. 동일한 본문은 현재 출처를 모은다. 새로 등록한 자료는 다음 동기화에 검색 가능하다. 위키의 동일 본문 해석은 Slack 발언을 제외하고 재사용한다.
- `search --at`은 Unix 초 기준 해당 시각까지의 날짜 있는 원문과 당시 승인된 근거만 조회한다. 현재 파일 시스템의 예전 버전을 재구성하지 않는다. 승인 여부는 이력에서 재생한다. 다른 버전으로 바뀐 외부 자료는 별도 보관본을 확인한다. 검색어 묶음은 채널의 `cache/search/terms.json`에서 편집한다.
- 자동 백업은 UTC 일별 최근 7개 세대를 별도 디렉터리에 유지한다. 수동 백업은 별도로 남는다. 원문·저널·위키·검토 내역·Git 이력·용어와 위키 상태를 담고 앱 토큰, Obsidian 설정, 실행 환경과 재생성할 검색 DB는 제외한다. 이 Mac의 기본 경로는 `~/.local/share/academy-ax/backups/T0CTCHE1LMD/C0CTCHE6XRD`다. 원본과 같은 디스크에 있어 기기를 잃으면 함께 사라질 수 있다.
- `backup --to`는 실제 마운트된 신뢰할 수 있는 별도 디스크의 전용 경로를 사용한다. 암호화된 볼륨을 권장한다. `recover`는 해시와 DB 검사를 거쳐 새 디렉터리로만 복원한다. 운영 경로를 바꾸려면 두 서비스를 중단하고 기존 폴더를 보존한 다음 복원본을 채널 폴더로 옮긴다. `sync`로 검색 DB를 재생성하고 `audit`을 확인한 후 서비스를 시작한다. Slack 인증은 별도다.
- `status`의 maintenance는 마지막 정기 작업 기록이다. `audit`은 저널, 원문 사본, 수집 파일 해시, 위키 문서·링크와 검색 구간, 벡터 수와 QMD 활성 문서 목록을 검사한다. 변경 직후에는 재색인한 다음 다시 확인한다. 캐시 손상이 계속되면 서비스를 중지하고 `cache/search`를 별도 위치로 이동한 후 용어 파일만 복사하고 재생성한다. 위키 편집 보호를 위해 `cache/wiki`는 유지한다.

```sh
./scripts/team ingest "https://example.org"
./scripts/team search --local --at 1798290988.988469 "학습 진단"
./scripts/team deep "수학 진단평가 서비스 공개 가격 비교"
./scripts/team reviews
./scripts/team audit
./scripts/team backup
./scripts/team recover "$SNAPSHOT" "$NEW_DIRECTORY"
```

터미널의 deep은 Slack에 게시하지 않고 검토 파일을 만든다. 별도 테스트는 `python3 -B -m unittest team.workflow_smoke team.ingest.smoke`로 공개 HTTPS, 임시 저널, 실제 검색·복원과 로컬 PDF/OCR을 검사한다. `python3 -B -m team.retrieval.benchmark`는 소규모 합성 자료로 검색 순위를 측정한다.

## 팀 위키 시작하기

[설계와 사례 조사](../docs/architecture/team-knowledge.md) · [인수 조건](../docs/specs/team-knowledge.md) · [검색 설치와 검증](retrieval/README.md)

Obsidian에서 별도 보관함 `Brain`의 **Map**을 연다. 원문 전체는 `messages`, 최근 발언은 `index`, 명시적 결정과 업무는 `00-Project/Current-State`에 있다. 요약에서 **원문**을 누르면 수신 당시 본문과 출처를 확인할 수 있다. 자동 문서에 있는 개념과 엔티티의 연결은 같은 자료에 등장했다는 뜻이다. 인용 일치만 검사하므로 해석의 정확성은 사람이 확인한다.

Slack 메시지 맨 앞에 표시를 붙인다. 같은 주제의 표기를 유지하면 나중에 같은 키로 갱신할 수 있다.

```text
[제안] MVP | 진단 결과 상담지를 먼저 검토
[결정] MVP | 상담지 시안으로 인터뷰 진행
[할일] 상담지 인터뷰 | 기획 담당이 후보 섭외
[차단] 상담지 인터뷰 | 일정 조율 중
[완료] 상담지 인터뷰 | 결과는 인터뷰 기록 참고
```

- 위 예시는 사용법이다. 사람의 발언에만 적용하고 팀 승인 여부는 따로 확인한다. 새 `[결정]`이 같은 키의 기존 결정을 대체한다. `|` 없이 쓴 결정은 독립적으로 남는다. 업무에는 `[진행]`, `[일정]`도 쓴다. 같은 스레드의 이전 답변 최대 4건과 다른 스레드의 담당자별 최근 초안 최대 3건은 검토안으로 전달한다.
- 사람이 작성할 곳은 `project.md`와 `00-Project`부터 `04-Research`까지의 주제 폴더다. 승인한 참고 문서는 `library/*.md`, 산출물은 `artifacts/` 하위 Markdown과 텍스트로 추가한다. 저장소의 README, AGENTS, docs Markdown과 보관함의 research- 및 brief- 보고서도 읽는다.
- `Note-`, `Event-`, `Current-State`, `05-Decisions`부터 `08-Agent-Memory`, `raw`, 지도와 색인은 자동 관리한다. 위키에서 생성한 주제 문서를 수정하면 동기화가 충돌을 표시하고 해당 파일의 자동 갱신과 색인을 보류한다. 수정본은 별도 이름으로 저장한다. raw와 저널 내보내기 파일은 갱신 때 덮어쓴다.
- 이 Mac의 `~/.local/share/academy-ax/state/T0CTCHE1LMD/C0CTCHE6XRD` 안에 SQLite 저널, Brain, 검색 캐시와 별도 `history.git`이 있다. 개인 위키 및 검색 인덱스와 분리한다. 팀의 공동 접근 경로는 Slack이다. 다른 기기에 보관함을 자동 복제하지 않는다.
- Slack 편집·삭제, 누락 이벤트, 첨부파일 본문, URL 대상 페이지, DM과 다른 채널은 자동 반영하지 않는다. 사본, 이전 원문, Git 이력, 모델 실행 기록, 캐시와 수동 백업은 자동 만료되지 않는다. 저장 내용은 로컬 평문이고 저장소 문서와 대화 일부가 개인 Codex 구독으로 처리된다. 채널에 공개 가능한 자료만 넣고 학생 개인정보와 인증값을 제외한다.

## 검색과 운영

저장소 루트에서 실행한다. 새 Slack 발언과 결정·업무는 즉시 저널에서 읽는다. 위키 생성과 검색 색인 갱신은 로그인 중 약 5분마다 별도 작업으로 실행한다. GitHub는 30분 주기로 `hsg2510/Academy-AX`의 최근 업데이트 이슈와 PR 합계 최대 100개, 커밋 최대 100개를 확인한다. 실패하면 이전 사본을 유지한다.

```sh
./scripts/team status
./scripts/team search --local "우리 고객의 Pain Point는?"
./scripts/team search "설정 단계에서 어떤 오류가 있었어?"
./scripts/team decisions
./scripts/team decisions --at 1798290988.988469
./scripts/team ask --role research "상담지 가설의 근거와 반례를 정리해줘"
./scripts/team lint
./scripts/team history
```

- `sync`는 로컬 자료와 기존 캐시로 재색인한다. `wiki`는 미처리 자료의 모델 추출을 수동 재시도한다. `github`는 강제 조회한다. `maintain`은 주기 작업과 동일하다. `restore` 뒤에 history에서 얻은 40자리 해시를 지정하면 보관함 옆의 새 restore- 디렉터리에 Markdown을 복원한다. 기존 위키는 그대로 유지한다. 로컬 이력은 기기 분실에 대비한 백업이 아니다.
- `status`에서 pending은 미처리 구간과 근거 비교 묶음의 합, deferred는 동일 입력에서 세 번 실패해 자동 재시도를 보류한 수다. 한 번에 최대 세 묶음, 묶음당 최대 12개를 모델에 보낸다. 성공한 자료는 재사용한다. 장문 요약은 원문 전체를 3,600자씩 나누어 처리하고 검색은 본문 전체를 구간으로 나눠 처리한다. 충돌은 conflicts, 링크 오류는 broken_links를 확인한다.
- `search --local`은 QMD BM25와 다국어 E5 검색을 결합한다. Slack은 팀 색인과 최신 원문을 함께 사용한다. 팀 자료는 역할과 작업에 따라 기본 18,000~40,000자, 추가 검색 한 번에 12,000자, 원문 이어 읽기 한 번에 8,000자까지 사용한다. 각 문서의 뒷부분을 이어 읽을 수 있다. 시각 정보가 없는 문서와 앱 자료는 현재 등록본을 사용한다.
- AX UX는 [전용 Figma 디자인 연결](design/README.md)로 시안과 프로토타입의 생성·수정·검증·스레드 공유를 처리한다. 공용 색상 변수와 버튼을 활용하려면 `[피그마 디자인 시스템]` 또는 `[피그마 프로토타입]`을 사용한다. 별도로 기존 Figma 파일을 위키에 읽어오려면 로컬에서만 `FIGMA_TOKEN`을 환경 변수로 설정하고 `./scripts/team figma 파일키`로 지정 파일을 갱신한다. 파일명과 깊이 3까지의 노드 이름을 읽는다. 이미지나 댓글은 수집하지 않는다. 토큰은 채팅과 저장소에 남기지 않는다.

## Slack 리스너

```sh
./scripts/team listen
./scripts/team listen --publish
```

동시에 리스너 한 개만 실행한다. 첫 번째 listen 명령은 초안만 남긴다. 두 번째는 실행 시점 이후의 새 메시지에만 발송한다. 생성 실패는 `./scripts/team retry`로 재등록한다. 발송 직전에 완료로 기록하므로 발송 오류가 나면 중복 방지를 위해 자동 재전송하지 않는다. 원래 스레드와 drafts.md를 대조한다.

`./scripts/team import < events.json`은 Slack event_callback 배열을 과거 자료로만 등록한다. Slack 표준 내보내기 ZIP은 직접 읽지 않는다. `BRAVE_API_KEY`를 별도로 설정한 뒤 `./scripts/team research "공개 검색어" "반례 검색어"`를 실행하면 Brave LLM Context에서 검색하고 검색 발췌를 분석한 뒤 재검토한 보고서를 Brain에 남긴다. 인용 방식이나 출처 개수 때문에 작업을 중지하지 않는다. 출처의 독립성과 사실관계는 직접 검토한다.

## 재설치

Mac에 설치한 Hermes의 커밋 `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`을 git archive로 `~/.local/share/academy-ax/hermes`에 풀고 해당 위치에서 Python 3.14로 `uv sync --frozen --no-dev --extra slack`을 실행했다. 기존 전역 Hermes 설치에 포함된 Python 실행 파일에 의존한다. 앱 설정 원본은 slack/apps에 있다. 비서 앱에만 connections:write 앱 토큰을 발급한다. 다섯 앱을 채널에 초대한다. 처음에는 `./scripts/team setup`으로 로컬 입력 화면을 열고 교체 시 `./scripts/team configure`로 다시 입력한다. 토큰은 저장소 밖 slack.json에 소유자 전용 평문으로 보관한다.

## 이 Mac의 상시 운영

로그인 시 `~/Library/LaunchAgents/local.academy-ax.hermes.plist`가 이 저장소의 코드를 발송 모드로 시작한다. 실행 중인 서비스는 변경된 Python 코드를 자동으로 다시 읽지 않는다. 배포 전 검증하고 재시작한다. 잠자기나 네트워크 단절 중 빠진 메시지는 자동으로 복원하지 않는다.

```sh
launchctl print gui/$(id -u)/local.academy-ax.hermes
launchctl kickstart -k gui/$(id -u)/local.academy-ax.hermes
launchctl bootout gui/$(id -u)/local.academy-ax.hermes
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/local.academy-ax.hermes.plist
```

위 명령은 순서대로 상태 조회, 즉시 재시작, 현재 로그인 동안 중지, 재등록에 쓴다. 로그는 팀 폴더의 listener.log와 listener.err다.

위키 작업은 별도로 관리한다. 새 Mac에서만 검색 도구를 설치하고 plist를 처음 생성한다. 이미 등록돼 있으면 상태 조회만 하면 된다.

```sh
./team/retrieval/setup
./scripts/install-team-wiki
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/local.academy-ax.wiki.plist
launchctl print gui/$(id -u)/local.academy-ax.wiki
```

작업 사이에는 not running과 last exit code 0이 정상이다. 로그는 wiki.log와 wiki.err에 남는다. 현재 로그인 동안 중지하려면 `launchctl bootout gui/$(id -u)/local.academy-ax.wiki`를 쓴다.

## 초기 검증 기록

2026-12-26 이 Mac에서 운영 자료로 각 질의를 한 번씩 실행했다. 시간은 검색 단계만 측정했으며 최종 답변 생성과 Slack 전송은 제외했다. 재정렬 포함 시간에는 로컬 검색을 다시 실행한 시간도 들어간다.

| 질문                                              |   로컬 | 재정렬 포함 | 관찰                                                                  |
| ------------------------------------------------- | -----: | ----------: | --------------------------------------------------------------------- |
| TEAM-BRAIN-09                                     | 0.61초 |     11.11초 | 두 경로에서 해당 명세를 찾았다.                                       |
| Why does a small academy owner need an assistant? | 0.68초 |      8.98초 | 단어 검색은 기술 자료를 노출했고 재정렬 후 Vision이 상위에 올랐다.    |
| 우리 고객의 Pain Point는?                         | 0.56초 |      7.86초 | 결합 검색의 첫 결과가 기능맵이었고 재정렬 후 고객 문제 요약이 앞섰다. |
| StudywithAI 기능맵에서 영상 설정 단계의 오류는?   | 0.74초 |     12.67초 | 재정렬 후에도 기능맵이 상위에 남았다.                                 |

네 질문의 결과로 전체 정확도나 응답 시간을 예측하기는 어렵다. 배포 검증에서는 실제 스레드의 이전 검토안을 참고해 비서의 재정렬과 리서치의 후속 답변 생성을 확인했다. 채널에 테스트 내용을 보내지 않았다. GitHub는 빈 저장소 조회까지 검증했다. Figma 위키 가져오기는 합성 응답으로 검증했고 전용 디자인 경로는 실제 생성, 수정, 캡처와 원 스레드 공유까지 검증했다.
