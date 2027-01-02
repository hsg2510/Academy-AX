const criterion = 'LEARN-GRAPH-01';
const cells = 'tbody tr:last-child td';
async function snapshot(qa) {
    const curves = await qa.see({ css: '.learning-curve', atLeast: 3 });
    const row = await qa.see({ css: cells, atLeast: 3 });
    return { points: curves.map((c) => c.attributes.points), values: row.map((c) => c.text) };
}
const valid = { before: ['4', '9', '8'], after: ['7', '9', '8'], changed: [true, false, false] };
export default {
    id: 'mixed-slope',
    title: '기울기 변경 후 관찰값과 곡선의 독립성',
    covers: [criterion],
    risk: '한 슬라이더가 다른 함수까지 바꾸면 학생이 계수의 역할을 잘못 이해한다.',
    start: '/lessons/mixed-functions-01',
    role: 'guest',
    evidence: [
        { criterion, quote: '‘관찰값’ 표에서 x가 3일 때의 값은 순서대로 ‘7’, ‘9’, ‘8’이다.' },
        { criterion, quote: '이차함수와 지수함수의 선은 바꾸기 전과 같다.' },
    ],
    reads: [
        'packages/components-math/src/react/mixed-graph-view.tsx',
        'contents/mixed-functions-01.json',
    ],
    accepts: [{ name: '일차함수만 변경', seen: valid }],
    rejects: [
        { name: '관찰값 오류', breaks: criterion, seen: { ...valid, after: ['4', '9', '8'] } },
        {
            name: '다른 선도 변경',
            breaks: criterion,
            seen: { ...valid, changed: [true, true, false] },
        },
    ],
    faults: [
        {
            kind: 'page',
            name: '바뀐 기울기를 표에 반영하지 않음',
            breaks: criterion,
            css: cells + ':first-of-type data',
            change: { to: 'text', text: '4' },
        },
    ],
    async observe(qa) {
        const before = await snapshot(qa);
        await qa.fill({ role: 'slider', name: '일차함수의 기울기' }, '2');
        const after = await snapshot(qa);
        return {
            before: before.values,
            after: after.values,
            changed: after.points.map(
                (p, i) => Boolean(p && before.points[i]) && p !== before.points[i]
            ),
        };
    },
    judge(seen) {
        return Object.keys(valid).flatMap((key) =>
            JSON.stringify(seen[key]) === JSON.stringify(valid[key])
                ? []
                : [
                      {
                          criterion,
                          expected: key + ' ' + valid[key].join(),
                          actual: key + ' ' + JSON.stringify(seen[key]),
                      },
                  ]
        );
    },
};
