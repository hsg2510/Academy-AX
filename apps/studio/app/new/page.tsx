import { connection } from 'next/server';
import type { ReactElement } from 'react';
import { listRequests } from '../../lib/scripted-generation';
import { selectGeneration } from '../../lib/select-generation';
import { Studio } from '../studio';

/** 만든 수업은 브라우저에만 있다. 주소를 다시 열면 빈 화면에서 시작한다. */
export default async function NewLessonPage(): Promise<ReactElement> {
    // 빌드할 때 화면을 만들어 두면 실행할 때의 키와 채팅의 안내가 달라진다.
    await connection();
    return (
        <Studio
            definition={null}
            examples={{ create: listRequests(null), edit: listRequests('new') }}
            scripted={selectGeneration(process.env).scripted}
        />
    );
}
