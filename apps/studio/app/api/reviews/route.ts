import { components } from '../../../lib/components';
import { createReviewHandler } from '../../../lib/review-handler';
import { selectGeneration } from '../../../lib/select-generation';

export const POST = createReviewHandler({
    components,
    // 빌드할 때가 아니라 요청을 받을 때 서버의 키를 읽는다.
    reviewer: { review: (context) => selectGeneration(process.env).reviewer.review(context) },
    onError: (error) => {
        console.error(error);
    },
});
