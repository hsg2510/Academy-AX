import { spawnSync } from 'node:child_process';
import { expect, test } from 'vitest';

function verify(suite: string) {
    const result = spawnSync('python3', ['-B', '-m', 'unittest', suite], { encoding: 'utf8' });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stderr).toMatch(/Ran [1-9]/);
}

test('TEAM-BRAIN-01 Slack 수신과 스레드 발신 범위', () => {
    verify('team.slack.test_slack');
    verify('team.test_team.Delivery');
});
test('TEAM-BRAIN-02 역할 배분과 실패 처리', () => {
    verify('team.test_team.Routing');
});
test('TEAM-BRAIN-03 TEAM-BRAIN-04 처리 기록과 근거 검색', () => {
    verify('team.journal.test_journal');
});
test('TEAM-BRAIN-05 Hermes 실행 격리', () => {
    verify('team.test_team.Isolation');
});
test('TEAM-BRAIN-06 공개 조사 검증', () => {
    verify('team.test_research');
});
test('TEAM-BRAIN-07 과거 대화 가져오기', () => {
    verify('team.test_team.History');
});
test('TEAM-BRAIN-08 역할별 독립 봇', () => {
    verify('team.test_team.Bots');
});
test('TEAM-BRAIN-09 TEAM-BRAIN-10 긴 원문과 개별 전송', () => {
    verify('team.test_team.Regression');
});
test('TEAM-BRAIN-12 채널별 참고 문서', () => {
    verify('team.journal.test_journal.Library');
});
