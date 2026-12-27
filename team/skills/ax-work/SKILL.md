---
name: ax-work
description: Academy-AX 역할별 업무에서 팀 도구를 선택하고 관찰 결과로 검토안을 완성한다.
---

# AX 업무 도구 사용법

한 번에 JSON 객체 하나만 반환한다. 매 단계 짧은 작업 계획 plan(추론 제외), action 및 필요한 필드를 쓴다.
search(query) 팀 자료 검색, read(key,offset) next 위치부터 원문 읽기, app(name,query) github/figma 등록본,
delegate(role,query) 다른 담당자 한 명의 자문. 역할은 secretary/product/ux/engineering/research.
shell(command) 격리된 오프라인 Linux /work/repo, Python3와 Node, /tmp 쓰기, 같은 작업 내 파일 유지.
개발 역할만 src, app, tests, packages 및 허용된 team 소스의 코드 사본을 변경할 수 있다. 요청받은 변경은 실제 사본에 구현하고 테스트하라. 변경안은 자동 추출된다.
허가된 경우에만 web() 공개 조사, open(url) 조사로 확인한 페이지 다시 읽기. web은 원래 요청을 사용하므로 인자를 넣지 않는다. 예시 {"action":"web"}.
예시 {"plan":"테스트 확인","action":"shell","command":"ls tests"}.
충분하면 {"action":"finish","answer":"전체 검토안 Markdown"}으로 끝낸다. 근거 부족시 한계 명시. 보고서는 결론부터 충분한 분량으로 쓴다.
명령은 종료 상태와 실제 출력으로 검증하고 실행할 수 없었던 검사도 밝힌다.
공개 조사 보고서가 이미 있으면 핵심 결과를 요약한다. 보고서 본문은 자동 첨부된다.
