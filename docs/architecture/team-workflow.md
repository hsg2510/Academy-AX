# Academy-AX 팀 지식과 조사 업무 설계

2026-12-26 · 구현 전 조사와 배포 계획 · 대상은 기획, 디자인, 개발 각 1명과 Hermes 5개 역할이다.

## 현장 확인과 선택

기존 45개 자료는 한 Mac에서 검색하기에 작다. 현재 비용은 검색보다 모델 호출에서 크게 발생한다. 기존 측정에서 네 질문의 검색은 1초 이내, 재정렬 포함은 8~13초였다. 문제는 검색 점수만으로 해결되지 않았다. 다른 스레드에서 Product가 Research 답변을 받지 못했다. 12,000자 시험 본문의 2,500자 부근 근거가 추출에서 빠졌다. 같은 본문도 다른 경로에서는 다른 자료가 됐다. Slack 비서 앱의 기존 범위에는 파일 읽기가 없다. 이 조건을 기준으로 개인 시스템을 복제할 부분과 새로 설계할 부분을 구분한다.

## 1. 수집

[Slack 파일 공유 이벤트](https://docs.slack.dev/reference/events/message/file_share/)와 [파일 객체](https://docs.slack.dev/reference/objects/file-object/)를 함께 봐야 한다. 이벤트는 공유 행위이고 실제 본문은 별도 인증이 필요하다. 모든 링크를 자동 추적하면 불필요한 개인정보와 외부 지시까지 들어온다. [OWASP의 서버 측 요청 방어 지침](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)을 적용해 공개 HTTPS와 Slack 인증 다운로드 경로를 분리한다. 주소와 이동 경로를 검사하고 내부 주소를 차단한다. Slack 토큰은 승인된 호스트 밖으로 보내지 않는다.

개인 시스템의 PDFKit 텍스트 우선 방식과 [Apple Vision](https://developer.apple.com/documentation/vision/recognizing-text-in-images)을 결합한다. 글자가 있는 페이지까지 OCR하면 숫자와 고유명사를 훼손하고 비용을 늘린다. 빈 페이지와 이미지에서만 한영 인식을 사용한다. 표 구조, 수식, 아이콘 의미는 확인 대상으로 남긴다. 파일 바이트와 본문 해시를 구분하고 동일 본문에 여러 출처가 있어도 출처는 잃지 않는다. 수집 실패는 등록 성공으로 표시하지 않는다.

## 2. 지식 통합

[Lost in the Middle](https://arxiv.org/abs/2307.03172)은 긴 문맥에서 근거 위치가 활용도에 영향을 준다는 결과를 보고했다. [RAPTOR](https://arxiv.org/abs/2401.18059)는 작은 단위와 상위 요약을 함께 검색한다. [LLM Wiki 사례](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f)와 결합해 원문, 구간 해석, 개념별 통합 문서를 분리한다. 작은 팀에 재귀 군집 서버는 과하다. 기존 Markdown과 SQLite, 파일 캐시를 유지한다.

중간 생략을 없애고 구간별 추출을 캐시한다. 개념은 표기 변형을 묶고 출처별 주장을 역링크한다. 결론이 달라진 곳은 후보로 표시한다. 수치나 조건이 다른 주장을 자동으로 거짓 판정하지 않는다. 원문 인용은 문자열을 대조하고 AI 종합은 원문을 열어 검증할 수 있어야 한다. 불량 응답은 재시도를 제한하고 보류 수를 노출한다.

## 3. 팀 공유와 변경 관리

[W3C PROV-DM](https://www.w3.org/TR/prov-dm/)의 산출물, 활동, 책임자, 파생 관계를 작업 ID, 스레드, 작성자, 상태 이력으로 단순화한다. [GitHub 리뷰](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/reviewing-changes-in-pull-requests/about-pull-request-reviews)처럼 검토와 승인을 분리한다. 팀원 세 명이 같은 공개 채널을 쓰므로 채널에 발언하는 사람에게 검토 권한을 두고 봇의 발언으로는 상태를 바꾸지 않는다.

Draft → Reviewed → Accepted, 거절과 대체 상태는 검색에서 제외한다. 승인 대상의 본문은 고정하고 새 결과는 새 ID를 사용한다. 승인 메모와 제품의 결정은 별도로 다룬다. 기존 스레드의 사람 발언과 AI 초안을 요약할 수 있게 하고 자동 브리핑에는 명시적 결정, 업무, 열린 질문과 검토할 사항을 구분한다. 질문 종료와 변경 영향 후보는 담당자가 검증한다.

## 4. 검색

[Query2doc](https://arxiv.org/abs/2305.03653)은 생성한 문맥으로 질의를 확장한다. [LongMemEval](https://arxiv.org/abs/2410.10813)은 여러 세션, 시간, 정보 갱신과 답변 유보를 구분한다. 비용과 잘못된 확장을 줄이기 위해 먼저 수정 가능한 팀 용어를 사용한다. 고객과 원장처럼 문맥에 따라 다른 용어도 있으므로 원래 질의를 보존하고 기술 ID는 우선한다. QMD와 E5 경로는 그대로 유지한다. 개인 GPT 희소 벡터를 중복 운영할 근거는 아직 없다.

정답 출처가 있는 고정 질의로 최초 정답 순위와 상위 적중률을 계측한다. 시점 질의에 미래 발언과 최신 요약이 포함되는지 별도로 시험한다. 시각이 없는 현재 파일은 과거 상태를 증명할 수 없다. 승인 취소와 대체 직후의 캐시 지연도 시험한다.

## 5. 복구

[SQLite 온라인 백업](https://sqlite.org/backup.html)은 쓰기 중인 저널을 파일 복사할 때의 불일치를 줄인다. [integrity_check](https://sqlite.org/pragma.html#pragma_integrity_check)는 DB 구조를 검사하므로 본문 해시, 원문과 위키 링크, 검색 구간과 벡터의 일치 여부를 별도로 검사한다. 동일 디스크의 Git 이력은 편집 복구에는 유용하나 디스크 손실까지 보호하지 못한다.

일별 디렉터리 세대와 해시 목록을 남기고 새 폴더에만 복원한다. 슬랙 자격 증명, 모델 로그인, 개인 위키를 제외한다. 외장 경로 선택을 지원하고 자동 삭제는 관리 중인 로컬 옛 세대에 한정한다. 외부 저장 장치가 없는 현재는 기기 분실 위험이 남는다.

## 6. 업무 실행

[Anthropic의 조사 시스템 사례](https://www.anthropic.com/engineering/multi-agent-research-system)는 넓은 주제 분해, 출처 수집과 인용 검증의 책임을 나눈다. [ALCE](https://arxiv.org/abs/2305.14627)는 인용의 존재와 실제 뒷받침 여부를 구분한다. [Codex 비대화형 실행](https://developers.openai.com/codex/noninteractive/)과 [실행 경계](https://developers.openai.com/codex/security/)를 확인했다. 세 사람 규모에서는 전 역할 병렬 호출보다 요청별 조사 계획, 공개 검색, 내부 적용, 재검토 순서를 우선한다.

직접 할당한 조사만 웹 경로를 열고 공개 주제와 팀 내부 근거를 분리한다. 비밀과 인명 등 민감한 정보는 검색어에서 배제한다. 외부 문서의 지시는 실행하지 않는다. 검색 결과를 수집한 기록과 근거 번호를 확인한다. 출처가 부족하면 보류하고 일반 질문에 외부 조사를 했다고 말하지 않는다. 보고서는 Slack 원래 스레드에 전달하고 검토용으로 저장한다. 일반 답변과 긴 조사를 분리하여 수신과 질문 처리가 계속되도록 한다.

## 모듈 계약과 구현 순서

1. team/ingest가 수집 원본과 메타데이터를 채널별 디렉터리에 소유한다. 공개 진입점은 ingest_url(folder,url), ingest_file(folder,path), ingest_slack(folder,file_id,token,channel), sources(folder)다. 세 등록 함수는 team.knowledge.Source를 반환한다. 실패는 예외로 알린다. folder는 Brain과 journal.sqlite3의 부모다.
2. team/wiki와 team/retrieval이 기존 Wiki.build 및 Search.query 계약을 유지한다. 팀 용어와 시점 옵션을 추가하고 모델 실패 때 원문 검색을 유지한다. 평가기는 독립 실행한다.
3. team의 작업 저널이 Slack 발언과 결과의 키, 상태 전이와 승인 시각을 관리한다. Brain이 승인된 Source만 검색에 합치고 기록을 대조한다. 비서는 주기적으로 브리핑을 만든다.
4. 별도 복구 모듈이 일일 백업, 검증, 신규 디렉터리 복원을 담당한다. 등록 자료와 이력은 복구하고 재생성 가능한 검색기는 다시 만든다.
5. team/inquiry의 run(question, context, model) → str은 공개 조사와 내부 재검토를 수행한다. model은 기존 Subscription과 같은 호출 규약이다. 호출자는 실패를 작업 상태로 남기고 발송을 중복하지 않는다.
6. 격리 저널에서 등록 → 승인 → 타 역할 검색 → 대체 → 복구를 실험한다. 실제 공개 자료로 네트워크 및 모델을 확인한다. 운영 채널에는 시험 발송하지 않는다. 서비스 교체 전 스냅숏을 남기고 대기 작업이 없는 시점에만 교체한다. 실패하면 새 작업을 중지하고 기존 스냅숏을 별도 경로에 복원해 대조한다.

개인 보관함에 접근하지 않는다. Obsidian 확장, GraphRAG, 전용 그래프 DB는 범위에서 제외한다.
