# Academy-AX 프로젝트 실행 규칙

## 명령

[AGENTS.md](../AGENTS.md)와 [README](../README.md)를 따른다. 공통 스킬의 `ade`는 저장소 루트에서 `pnpm ade`로 부른다. 처음에는 `pnpm install --frozen-lockfile`과 `pnpm setup:ade`를 실행한다. 사내 npm의 고정 배포본과 의존성을 검증한다. 새 worktree는 `bash scripts/setup-worktree.sh`로 준비한다. 갱신 시 `pnpm ade project onboard --check`의 계획과 검사 범위를 검토한다. 기존 설치와 QA 이력은 로컬에 유지한다.

## 구조

Studio는 교사용, Learn은 학생용 Next.js 앱이다. 공개 진입점과 패키지 의존 방향을 지킨다. TypeScript, ESLint, Prettier, Vitest, Playwright 설정은 팀에서 관리한다. 제품 코드의 복잡도 10, 중첩 3, 구문 12와 순환 참조 및 중복 검사 기준을 지킨다. 경로 변경 전후에는 실제 적용 설정과 테스트 수집 목록을 대조한다.

## 시험 환경

- `pnpm check`, `pnpm test`, `pnpm e2e`를 실행한다. 일반 E2E는 빌드 후 Playwright가 Studio(4310, STUDIO_GENERATOR=scripted)와 Learn(4311)을 띄우고 종료한다.
- 고급 E2E는 빌드한 Studio를 `STUDIO_GENERATOR=scripted pnpm --filter @learning/studio start`로 별도 기동한다. 직접 띄운 서버에서 `pnpm ade project e2e http://127.0.0.1:4310`과 `pnpm ade qa sync --e2e`를 실행한 뒤 그 서버만 종료한다.
- CI 전용 브라우저 QA는 격리된 scripted Studio의 예시 수업, 혼합 함수 수업과 새 수업 화면을 대상으로 한다. .ade/browser-qa/index.mjs는 수업 화면 간 이동과 슬라이더 변경만 허용한다. 개발 중에는 탐색하지 않는다.
- AX-CODE와 AX-MAP은 별도로 생성한 정적 HTML이다. Studio 주소를 붙이지 않고 tests/e2e/code-map.spec.ts와 project-map.spec.ts에서 확인한다. 두 화면의 문서와 활성 E2E를 .ade/onboard.json에 연결한다. 고정한 1.2.0은 이 선언을 읽어 두 화면을 Studio 시작 경로에서 제외한다. 도입 검사에서 offlineScreens 두 건과 Studio 시작 경로 세 건을 확인하고, review-routes가 남으면 선언과 명세의 경로를 대조한다.

## 안전 제약

운영 데이터와 실제 모델을 시험에 쓰지 않는다. 탐색에서는 채팅 제출, 생성, 검토 요청, 저장 및 외부 전송을 금지한다. 지도용 공급자는 ADE_AI_PROVIDER로 선택하고 기본값은 Claude다. 실패하면 다른 공급자로 전환하지 않는다. 인증 값과 실행 기록은 Git에 넣지 않는다.

## 완료 기준

개발 중 `pnpm ade qa check --development`를 확인하고 기존 `pnpm ade qa check` 전체 판정도 유지한다. 실제 E2E 결과와 CI 대기는 구분한다. 공통 스킬 7단계의 지도 생성 명령은 이 저장소에서 `python3 -B scripts/code-map/finish.py`로 대체한다. 이 명령은 전체 검증을 다시 실행하고 Python 호출 관계와 기존 지도 해설을 보존한다. 새 AI 해설에 외부 전송이 필요하면 승인 범위를 확인한다. 일반 ADE 지도로 docs/code-map.html을 덮어쓰지 않는다.
