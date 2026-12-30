import { CONTRACT_VERSION } from '@learning/contract';
import type { LearningPlugin } from '@learning/contract';
import { functionGraph } from './function-graph.js';
import { mixedGraph } from './mixed-graph.js';

/** 수학 교과의 컴포넌트. 버전 1을 쓰는 수업이 있으므로 그래프의 두 버전을 함께 제공한다. */
export const mathPlugin: LearningPlugin = {
    id: 'math',
    contractVersion: CONTRACT_VERSION,
    components: [functionGraph, mixedGraph],
};
