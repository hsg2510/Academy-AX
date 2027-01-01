---
id: CODE-QUALITY
title: 코드 변경 사전 검사
status: ready
roles: [developer]
code:
    [
        eslint.config.mjs,
        package.json,
        scripts/eslint/graph.ts,
        scripts/eslint/report.ts,
        scripts/eslint/duplicates.ts,
        scripts/eslint/check-duplicates.ts,
        apps/shared,
    ]
---

# 코드 변경 사전 검사

## 목적

개발자가 병합 전에 의존 방향, 타입과 비동기 처리 오류를 찾고 제품의 복잡도와 중복도 필수 검사로 차단한다.

## 인수 조건

### CODE-QUALITY-01 제품 경계와 테스트 실행 범위를 지킨다

- 검증: unit
- 조작: 다른 앱 재수출, 학생 앱의 저작 어댑터 사용, 정의의 화면 참조, 도메인 시계 접근, 단독 테스트를 검사한다.
- 기대: 위반은 실패하고 같은 앱과 화면에서 정의를 사용하는 코드는 통과한다.

### CODE-QUALITY-02 잘못된 계약과 순환을 차단한다

- 검증: unit
- 조작: 포트 메서드, 좁은 타입 단언, 무시한 Promise와 서로 참조하는 제품 소스를 검사한다.
- 기대: 필수 검사에서 실패하며 정상 계약과 순환 없는 참조는 허용한다.

### CODE-QUALITY-03 복잡도와 중복을 필수 조건으로 검사한다

- 검증: unit
- 조작: 허용 한계와 한계 초과 함수를 검사하고 기존 중복 및 새로운 복제를 확인한다.
- 기대: 제품 함수의 복잡도 10, 깊이 3, 구문 12까지 허용한다. 초과하거나 주석과 서식을 뺀 같은 60토큰이 두 곳에 있으면 기준 커밋과 무관하게 lint가 실패한다. 보고서는 추가와 해소를 구분한다.
