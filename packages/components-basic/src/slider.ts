import { defineComponent } from '@learning/contract';
import { z } from 'zod';

export const sliderProps = z.strictObject({ label: z.string().min(1) });

/** 범위와 간격은 연결한 변수가 소유한다. 슬라이더에 같은 규칙을 다시 적지 않는다. */
export const slider = defineComponent({
    type: 'basic.slider',
    version: 1,
    description: '연결한 숫자 변수를 바꾸는 조작 장치',
    props: sliderProps,
    bindings: ['value'],
    screen: ({ label }) => ({ controls: [{ name: label, binding: 'value' }] }),
});
