import { basicPlugin } from '@learning/components-basic';
import { mathPlugin } from '@learning/components-math';
import { createRegistry } from '@learning/contract';

/** 이 앱이 실행할 수 있는 컴포넌트. 서버의 검증과 브라우저의 실행이 함께 사용한다. */
export const components = createRegistry([basicPlugin, mathPlugin]);
