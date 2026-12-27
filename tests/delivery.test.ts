import { test } from 'vitest';
import { verify } from './python';

test('AX-HERMES-03 실패한 담당자의 보류 안내는 근거나 검토안에 포함되지 않는다', () => {
    verify('team.test_delivery.Quick');
});
test('AX-HERMES-04 보류 작업은 재실행하지 않고 후속 업무를 처리한다', () => {
    verify('team.test_delivery.Queue');
});
test('AX-HERMES-05 디자인 미리보기와 해시를 함께 백업하고 복원한다', () => {
    verify('team.test_delivery.Preview');
});
