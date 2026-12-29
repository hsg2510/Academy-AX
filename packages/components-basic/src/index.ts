import { CONTRACT_VERSION } from '@learning/contract';
import type { LearningPlugin } from '@learning/contract';
import { multipleChoice } from './multiple-choice.js';
import { slider } from './slider.js';
import { text } from './text.js';

/** 교과와 관계없이 사용하는 안내문, 슬라이더, 객관식 */
export const basicPlugin: LearningPlugin = {
    id: 'basic',
    contractVersion: CONTRACT_VERSION,
    components: [text, slider, multipleChoice],
};
