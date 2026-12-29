import type { ComponentView } from '@learning/renderer-react';
import { multipleChoiceView } from './multiple-choice-view.js';
import { sliderView } from './slider-view.js';
import { textView } from './text-view.js';

/** 기본 플러그인의 모든 컴포넌트를 표시하는 React 화면 */
export const basicViews: readonly ComponentView[] = [textView, sliderView, multipleChoiceView];
