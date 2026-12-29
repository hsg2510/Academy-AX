import path from 'node:path';
import type { NextConfig } from 'next';

const config: NextConfig = {
    // 에이전트 지침은 저장소 루트의 AGENTS.md에서 관리한다. 개발 서버가 앱마다 만들지 않게 한다.
    agentRules: false,
    experimental: { agentUpgrade: false },
    // 수업 파일과 워크스페이스 패키지가 앱 폴더 밖에 있다.
    turbopack: { root: path.join(import.meta.dirname, '../..') },
};

export default config;
