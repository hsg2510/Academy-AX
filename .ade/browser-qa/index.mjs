// 격리된 Studio에서 수업만 탐색한다. 채팅 제출, 저장, 생성, 채점은 허용하지 않는다.
const mixed = '/lessons/mixed-functions-01';
const starts = ['/', mixed, '/new'];
const sliders = {
    '/': [['밑', ['2', '3', '4']]],
    [mixed]: [
        ['일차함수의 기울기', ['1', '2', '3']],
        ['이차함수에서 x² 앞의 수', ['0.5', '1', '2']],
        ['지수함수의 밑', ['1.5', '2', '2.5']],
    ],
    '/new': [],
};

async function observe(qa) {
    const { path } = await qa.page();
    if (!starts.includes(path)) throw new Error('Studio 수업 화면만 지원합니다.');
    if (path === '/new') {
        const editor = await qa.one({ role: 'textbox', name: '만들 수업' });
        return { screen: path, path, empty: editor.value === '', values: [] };
    }
    const values = (await qa.see({ css: 'input[type=range]' })).map((el) => el.value);
    const row = await qa.see({ css: 'tbody tr:last-child td data' });
    const outputs = await qa.see({ css: 'output' });
    const x = await qa.one({ css: 'tbody tr:last-child th[scope=row]' });
    return {
        screen: path + ' ' + values.join(','),
        path,
        values,
        x: x.text,
        shown: outputs.map((el) => el.text),
        row: row.map((el) => el.text),
    };
}

function actions({ state }) {
    const list = starts
        .filter((p) => p !== state.path)
        .map((path) => ({
            id: path === mixed ? 'open-mixed' : path === '/' ? 'open-example' : 'open-new',
            title: '수업 화면 ' + path,
            steps: [{ kind: 'open', path }],
        }));
    sliders[state.path].forEach(([name, options], i) => {
        for (const value of options)
            if (value !== state.values[i])
                list.push({
                    id: 'slider-' + i + '-' + value.replace('.', '-'),
                    title: name + ' ' + value,
                    steps: [{ kind: 'fill', target: { role: 'slider', name }, value }],
                });
    });
    return list;
}

function judge({ before, action, after }) {
    const failures = [];
    function check(invariant, expected, actual) {
        if (JSON.stringify(expected) !== JSON.stringify(actual))
            failures.push({
                invariant,
                expected: JSON.stringify(expected),
                actual: JSON.stringify(actual),
            });
    }
    const step = action?.steps[0];
    if (step?.kind === 'open') check('lesson-opened', step.path, after.path);
    if (step?.kind === 'fill' && before) {
        const expected = [...before.values];
        const index = sliders[before.path].findIndex(([name]) => name === step.target.name);
        expected[index] = step.value;
        check('coefficient-changed', [before.path, ...expected], [after.path, ...after.values]);
    }
    if (after.path === '/new') check('empty-composer', true, after.empty);
    else {
        check('slider-output', after.values, after.shown);
        const [a, b, c] = after.values.map(Number);
        // 앱의 수식 엔진을 호출하지 않고 화면에서 읽은 계수로 계산한다.
        const expected = after.path === mixed ? [3, 3 * a + 1, 9 * b, c ** 3] : [2, a ** 2];
        check(
            'probe-values',
            expected.map((n) => String(Number(n.toFixed(3)))),
            [after.x, ...after.row]
        );
    }
    return failures;
}

export default {
    version: 1,
    starts,
    role: 'guest',
    allow: { steps: ['open', 'fill'], paths: starts },
    invariants: [
        { id: 'lesson-opened', title: '요청한 수업 화면이 열린다' },
        {
            id: 'coefficient-changed',
            title: '선택한 계수만 목표값으로 바뀐다',
            criterion: 'LEARN-GRAPH-01',
        },
        { id: 'slider-output', title: '슬라이더와 옆의 표시값이 같다' },
        { id: 'probe-values', title: '표의 마지막 관찰값이 수식의 계산 결과와 같다' },
        { id: 'empty-composer', title: '새 수업을 열면 요청 입력란이 비어 있다' },
    ],
    observe,
    actions,
    judge,
};
