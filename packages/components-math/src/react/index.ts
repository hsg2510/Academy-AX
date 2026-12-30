import type { ComponentView } from '@learning/renderer-react';
import { functionGraphView } from './function-graph-view.js';
import { mixedGraphView } from './mixed-graph-view.js';

/** 수학 플러그인의 모든 컴포넌트를 표시하는 React 화면 */
export const mathViews: readonly ComponentView[] = [functionGraphView, mixedGraphView];
