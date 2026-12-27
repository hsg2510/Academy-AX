---
id: AX-PROVIDER
title: ADE 0.5.0 공통 개발 절차와 Academy-AX 지도
status: ready
roles: [member]
code: [scripts/setup-ade.sh, scripts/code-map/ade.ts, scripts/code-map/explain.py, package.json]
---

## 목적

고정한 ADE 원본으로 개발과 QA를 실행하고, Academy-AX 전용 지도에는 같은 공급자의 격리된 실행 환경을 사용한다.

## 인수 조건

### AX-PROVIDER-01 원본 설치와 공급자 선택

- 검증: unit
- 위험: 높음
- 조작: 설치된 CLI 버전과 원본 커밋을 확인하고 지도에서 공급자를 생략하거나 claude, codex, 잘못된 값을 전달한다.
- 기대: 원본 5ba1cdf1a7a6111094401dbb98a299d9e99e9c2d의 0.5.0을 수정하지 않고 실행한다. 환경 변수 ADE_AI_PROVIDER가 없으면 ADE 기본값인 Claude를 쓰고 명시한 공급자의 오류는 다른 공급자로 전환하지 않는다.

### AX-PROVIDER-02 공통 QA와 스킬

- 검증: unit
- 위험: 높음
- 조작: 로그인 정보가 없는 프로젝트에서 명세와 테스트를 대조하고 두 에이전트의 개발 절차를 확인한다.
- 기대: pnpm ade는 원본 진입점을 사용한다. qa check는 AI를 실행하지 않는다. 두 에이전트는 같은 IOD 설계 템플릿과 GoF 가이드를 읽고 완료 단계에서 Academy-AX 지도를 갱신한다.

### AX-PROVIDER-03 지도 분류와 설명

- 검증: unit
- 위험: 높음
- 조작: 새 기능 분류와 설명을 생성한 후 응답 오류와 잘못된 결과를 재현한다.
- 기대: ADE 어댑터에 분류와 설명의 구조를 전달한다. 기존 캐시와 Python 호출 관계, 변경 비교, 게시 전 검증을 유지하고 실패하면 기존 지도를 보존한다.
