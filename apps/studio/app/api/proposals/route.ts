import { components } from '../../../lib/components';
import { createProposalHandler } from '../../../lib/proposal-handler';
import { selectGeneration } from '../../../lib/select-generation';

export const POST = createProposalHandler({
    components,
    // 빌드할 때가 아니라 요청을 받을 때 서버의 키를 읽는다.
    generation: {
        generate: (context) => selectGeneration(process.env).generation.generate(context),
    },
    onError: (error) => {
        console.error(error);
    },
});
