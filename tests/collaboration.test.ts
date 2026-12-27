import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { test } from 'vitest';
import { verify } from './python';

test('AX-COLLAB-01 AX-COLLAB-02 AX-COLLAB-03 역할별 실행, 위임과 중단', () => {
    verify('team.collab.test_flow');
});
test('AX-COLLAB-04 AX-COLLAB-05 AX-COLLAB-06 상호 검토, 공개 범위와 제안', () => {
    verify('team.collab.test_dialog');
});
test('AX-COLLAB-02 AX-COLLAB-04 AX-COLLAB-06 역할별 Hermes 판단과 검토', () => {
    verify('team.turns.test_turns');
});

// The offline Engineering copy contains no host runtimes or credentials.
if (existsSync(path.join(homedir(), '.local/share/academy-ax/hermes/.venv/bin/python'))) {
    test('AX-COLLAB-02 AX-COLLAB-03 실제 Hermes Kanban의 실행권과 의존성', () => {
        verify('team.kanban.test_board');
    });
    test('AX-COLLAB-01 AX-COLLAB-03 AX-COLLAB-04 AX-COLLAB-05 AX-COLLAB-06 AX-COLLAB-10 스레드 협업과 중단 복구', () => {
        verify('team.collab.test_native');
    });
}

test('AX-COLLAB-07 AX-COLLAB-08 AX-COLLAB-10 문장과 제목 보존 및 종합 결과 발송', () => {
    verify('team.collab.test_publication');
});
test('AX-COLLAB-09 Slack 강조와 링크를 안전하게 표시한다', () => {
    verify('team.slack.test_format');
});
