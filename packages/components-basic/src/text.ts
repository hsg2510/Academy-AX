import { defineComponent } from '@learning/contract';
import { z } from 'zod';

export const textProps = z.strictObject({ text: z.string().min(1) });

export const text = defineComponent({
    type: 'basic.text',
    version: 1,
    description: '학생에게 보여 줄 안내문',
    props: textProps,
    bindings: [],
    screen: ({ text }) => ({ texts: [{ path: ['text'], text, role: 'guide' }] }),
});
