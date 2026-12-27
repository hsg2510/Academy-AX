import { test } from 'vitest';
import { verify } from './python';

test('TEAM-KNOWLEDGE-01 원문과 버전 중복 방지', () => {
    verify('team.test_brain.Inputs');
});
test('TEAM-KNOWLEDGE-02 TEAM-KNOWLEDGE-03 근거 기반 위키와 결정 이력', () => {
    verify('team.wiki.test_wiki');
});
test('TEAM-KNOWLEDGE-04 결합 검색과 재정렬', () => {
    verify('team.retrieval.test_retrieval');
});
test('TEAM-KNOWLEDGE-05 대화와 역할별 기억', () => {
    verify('team.test_brain.Context');
});
test('TEAM-KNOWLEDGE-06 팀 전용 이력과 복원', () => {
    verify('team.test_brain.History');
});
test('TEAM-KNOWLEDGE-07 외부 자료 수집', () => {
    verify('team.test_brain.Adapters');
});
test('TEAM-KNOWLEDGE-08 위키 재실행과 장애 대응', () => {
    verify('team.test_brain.Lifecycle');
});
test('TEAM-FLOW-01 웹, OCR, 첨부파일 및 원본 검증', () => {
    verify('team.ingest.test_ingest');
});
test('TEAM-FLOW-02 TEAM-FLOW-04 장문 통합, 용어 및 시점 검색', () => {
    verify('team.wiki.test_wiki');
    verify('team.retrieval.test_retrieval');
});
test('TEAM-FLOW-03 TEAM-FLOW-05 TEAM-FLOW-07 검토와 발송, 백업과 복원', () => {
    verify('team.test_flow');
});
test('TEAM-FLOW-06 공개 웹 근거 확인과 보고서 재검토', () => {
    verify('team.inquiry.test_inquiry');
});
test('AX-RUN-01 격리 및 변경안', () => {
    verify('team.sandbox.test_sandbox');
});
test('AX-RUN-02 동적 문맥과 팀 자료', () => {
    verify('team.attention.test_attention');
});
test('AX-RUN-03 첨부파일과 수신 범위', () => {
    verify('team.deliverables.test_deliverables');
});
test('AX-RUN-04 AX-RUN-05 AX-RUN-06 제공자, 자율 실행과 전달', () => {
    verify('team.test_runtime');
});
test('AX-RUN-07 Slack 링크 참조와 조사 보류 원인', () => {
    verify('team.test_linked');
});
test('AX-RUN-08 Research 보고서 작성 예산 20분', () => {
    verify('team.test_linked.Writing');
});
test('AX-RUN-09 역할별 업무 실행 시간과 모델 연결', () => {
    verify('team.test_budget');
});
test('AX-FIG-01 AX-FIG-03 AX-FIG-04 UX 전용 문서 범위와 검증된 공유', () => {
    verify('team.design.test_flow');
});
test('AX-FIG-02 편집 가능한 Figma 프레임과 변경 충돌 보호', () => {
    verify('team.design.render.test_render');
});
test('AX-FIG-05 도달하고 돌아올 수 있는 프로토타입', () => {
    verify('team.design.flow.test_schema');
});
test('AX-FIG-06 AX-FIG-07 디자인 시스템 바인딩과 검증된 화면 전환', () => {
    verify('team.design.test_prototype');
});
test('AX-RUN-10 AX-RUN-12 공개 페이지 재열람과 작업 중단 단계 기록', () => {
    verify('team.test_interruptions');
});
