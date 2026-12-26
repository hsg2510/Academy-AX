"""Three connected views with fictional group-level learning data."""


def _step(name, number, title, children):
    return dict(
        name=name,
        width=420,
        pad=26,
        gap=22,
        bg="surface",
        children=[
            dict(
                name="단계",
                dir="row",
                children=[
                    dict(text="AX   /   수학", size=15, bold=True, color="accent"),
                    dict(
                        text=f"상담 준비    0{number} / 03",
                        size=14,
                        bold=True,
                        color="muted",
                        align="right",
                    ),
                ],
            ),
            dict(text=title, size=29, bold=True),
            *children,
        ],
    )


EXAMPLE = {
    "screens": [
        _step(
            "진단 결과",
            1,
            "어디서 막혔을까요?",
            [
                dict(
                    name="진단 점수",
                    bg="accent",
                    radius=18,
                    pad=22,
                    gap=6,
                    children=[
                        dict(text="중등 2학년   ·   일차부등식 진단", size=14, color="tint", bold=True),
                        dict(text="75점", size=46, bold=True, color="surface"),
                        dict(text="20문항 중 15문항을 맞혔어요.", color="surface", size=15),
                    ],
                ),
                dict(
                    name="단원별 결과",
                    gap=12,
                    children=[
                        dict(text="단원별 정답률", size=19, bold=True),
                        *[
                            dict(
                                name=unit,
                                dir="row",
                                children=[
                                    dict(text=unit, size=15),
                                    dict(text=score, size=15, bold=True, color=color, align="right"),
                                ],
                            )
                            for unit, score, color in [
                                ("유리수와 순환소수", "100%   ·   우수", "accent"),
                                ("식의 계산", "80%   ·   양호", "muted"),
                                ("일차부등식", "40%   ·   보완", "warning"),
                                ("연립일차방정식", "80%   ·   양호", "muted"),
                            ]
                        ],
                    ],
                ),
                dict(
                    name="진단 메모",
                    bg="tint",
                    pad=18,
                    radius=14,
                    gap=6,
                    children=[
                        dict(text="상담 포인트", bold=True, color="accent", size=14),
                        dict(
                            text="음수로 나눌 때 부등호의 방향이 바뀌는 이유를 함께 확인해 보세요.",
                            size=16,
                        ),
                    ],
                ),
                dict(button="상담 결과지 미리보기", to=2),
            ],
        ),
        _step(
            "상담 결과지 미리보기",
            2,
            "상담 내용을 확인해 주세요",
            [
                dict(
                    name="요약",
                    bg="tint",
                    pad=20,
                    radius=16,
                    gap=8,
                    children=[
                        dict(text="중등 2학년    /    진단 결과", color="accent", size=14, bold=True),
                        dict(text="75점    ·    15 / 20문항 정답", size=22, bold=True),
                    ],
                ),
                dict(
                    name="학습 피드백",
                    gap=10,
                    children=[
                        dict(text="잘하고 있어요", bold=True, size=18),
                        dict(
                            text="유리수와 순환소수 문제를 모두 맞혔어요. 계산의 기본기가 탄탄합니다.",
                            color="muted",
                        ),
                        dict(text="다음 2주간의 목표", bold=True, size=18),
                        dict(
                            text="매일 부등식 5문제를 풀고, 음수로 나누는 단계에서 부등호가 바뀌었는지 직접 표시해 보세요.",
                            color="muted",
                        ),
                    ],
                ),
                dict(text="저장한 결과지는 상담 기록에서 다시 볼 수 있어요.", size=14, color="muted"),
                dict(
                    name="결과지 작업",
                    gap=10,
                    children=[
                        dict(button="상담 결과지 저장하기", to=3),
                        dict(button="진단 결과 다시 보기", variant="secondary", to=1),
                    ],
                ),
            ],
        ),
        _step(
            "저장 완료",
            3,
            "상담 결과지를 저장했어요",
            [
                dict(
                    name="저장 상태",
                    bg="accent",
                    radius=18,
                    pad=24,
                    gap=10,
                    children=[
                        dict(text="저장 완료", color="tint", size=15, bold=True),
                        dict(
                            text="중등 2학년\n일차부등식 진단 결과지",
                            size=24,
                            bold=True,
                            color="surface",
                        ),
                        dict(text="상담 기록    /    진단 결과지", color="surface", size=14),
                    ],
                ),
                dict(
                    name="후속 상담",
                    bg="canvas",
                    radius=14,
                    pad=18,
                    gap=8,
                    children=[
                        dict(text="다음 상담에서 확인할 점", size=17, bold=True),
                        dict(
                            text="2주 뒤 같은 유형을 다시 풀어 보고 부등호 방향을 스스로 설명할 수 있는지 확인하세요.",
                            color="muted",
                        ),
                    ],
                ),
                dict(text="이 결과지는 아직 학부모에게 공유되지 않았어요.", color="muted", size=14),
                dict(
                    name="이동",
                    gap=10,
                    children=[
                        dict(button="진단 결과로 돌아가기", to=1),
                        dict(button="저장한 결과지 보기", variant="secondary", to=2),
                    ],
                ),
            ],
        ),
    ]
}
