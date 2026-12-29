import { CONTRACT_VERSION } from '@learning/contract';
import type { LearningPlugin } from '@learning/contract';
import { functionGraph } from './function-graph.js';

/** 수학 교과의 컴포넌트 */
export const mathPlugin: LearningPlugin = {
    id: 'math',
    contractVersion: CONTRACT_VERSION,
    components: [functionGraph],
};
