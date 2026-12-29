import { defineComponent } from '@learning/contract';
import { z } from 'zod';

export const text = defineComponent({
    type: 'basic.text',
    version: 1,
    description: '학생에게 보여 줄 안내문',
    props: z.strictObject({ text: z.string().min(1) }),
    bindings: [],
});
