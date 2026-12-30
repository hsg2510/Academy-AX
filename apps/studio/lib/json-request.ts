/**
 * 요청 본문의 JSON을 읽는다. JSON 형식이라고 밝히지 않은 요청은 읽지 않는다.
 * 브라우저는 이 형식의 요청을 다른 출처로 보내기 전에 서버의 허락을 구한다.
 * 그래서 다른 웹 페이지가 교사의 브라우저로 모델을 부르지 못한다.
 *
 * @returns 본문의 값. 형식을 밝히지 않았거나 읽을 수 없으면 undefined
 */
export async function readJsonBody(request: Request): Promise<unknown> {
    const type = request.headers.get('content-type')?.split(';', 1)[0]?.trim();
    if (type !== 'application/json') return undefined;
    try {
        return await request.json();
    } catch {
        return undefined;
    }
}
