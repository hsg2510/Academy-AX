import { validateLesson } from '@learning/contract';
import type { AuthorLesson } from '@learning/contract';
import { components } from './components';
import { proposalReply } from './proposal-reply';
import type { ProposalReply } from './proposal-reply';

/** 응답을 기다리는 최대 시간(밀리초) */
const TIMEOUT = 60_000;

/** 제안 요청의 결과. `unavailable`은 같은 요청을 다시 보낼 수 있는 실패다. */
export type ProposalResult =
    | { readonly kind: 'proposal'; readonly lesson: AuthorLesson }
    | Exclude<ProposalReply, { kind: 'proposal' }>
    | { readonly kind: 'unavailable' };

/**
 * 요청과 현재 수업을 서버에 보낸다. 실패도 결과로 반환하며 예외를 던지지 않는다.
 *
 * @param lesson 고칠 수업. 새 수업을 만들 때는 undefined
 */
export async function requestProposal(
    text: string,
    lesson: AuthorLesson | undefined
): Promise<ProposalResult> {
    try {
        const response = await fetch('/api/proposals', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ text, lesson: lesson?.definition ?? null }),
            signal: AbortSignal.timeout(TIMEOUT),
        });
        if (!response.ok) return { kind: 'unavailable' };
        const reply = proposalReply.parse(await response.json());
        if (reply.kind !== 'proposal') return reply;
        const proposed = validateLesson(components, reply.lesson);
        return proposed.ok ? { kind: 'proposal', lesson: proposed.value } : { kind: 'unavailable' };
    } catch {
        // 연결 실패, 시간 초과, 읽을 수 없는 응답은 모두 다시 보낼 수 있는 실패다.
        return { kind: 'unavailable' };
    }
}
