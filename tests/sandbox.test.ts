import { test } from 'vitest';
import { verify } from './python';

test('AX-CODE-09 AX-HERMES-06 AX-HERMES-07 AX-RUN-11 개발 사본의 팀 구현과 검증 자료, 변경안 범위', () => {
    verify('team.sandbox.test_project');
});
