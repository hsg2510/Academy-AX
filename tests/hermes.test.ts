import { test } from 'vitest';
import { verify } from './python';

test('AX-HERMES-01 AX-HERMES-02 AX-HERMES-08 역할 설정과 도구 실행', () => {
    verify('team.test_hermes');
});
