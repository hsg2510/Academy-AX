import path from 'node:path';
import ts from 'typescript';

const root = path.resolve(import.meta.dirname, '../..');

function appViolation(owner, target, name) {
    const [area, folder] = path.relative(root, target).split(path.sep);
    if (area === 'apps' && folder !== owner && folder !== 'shared')
        return '다른 앱의 내부 구현을 참조할 수 없습니다.';
    if (area === 'packages' && !name.startsWith('@learning/'))
        return '패키지 공개 진입점을 사용하세요.';
    if (
        (owner === 'learn' || owner === 'shared') &&
        /^@learning\/(?:llm-adapters|authoring)(?:\/|$)/u.test(name)
    )
        return '학생 앱과 공통 코드는 저작 도구와 생성 어댑터를 직접 참조하지 않습니다.';
}

function definitionViolation(owner, target) {
    const relative = path.relative(path.join(root, 'packages', owner, 'src'), target);
    if (relative.split(path.sep)[0] === 'react')
        return '컴포넌트 정의가 화면을 참조할 수 없습니다.';
}

export default {
    meta: { type: 'problem', schema: [] },
    create(context) {
        const source = context.filename;
        const [area, owner] = path.relative(root, source).split(path.sep);
        const options = context.sourceCode.parserServices.program.getCompilerOptions();
        const violation = area === 'apps' ? appViolation : definitionViolation;
        function check(node) {
            const name = node.source?.value;
            if (typeof name !== 'string') return;
            const target =
                ts.resolveModuleName(name, source, options, ts.sys).resolvedModule
                    ?.resolvedFileName ?? path.resolve(path.dirname(source), name);
            const message = violation(owner, target, name);
            if (message) context.report({ node: node.source, message });
        }
        return {
            ImportDeclaration: check,
            ExportNamedDeclaration: check,
            ExportAllDeclaration: check,
        };
    },
};
