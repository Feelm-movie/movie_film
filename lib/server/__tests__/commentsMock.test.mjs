// 가짜 응답의 한줄평(comments) 확인. 화면이 "3개 있음"·"아직 없음(빈 배열)"·"칸 숨김"을 모두 볼 수 있어야 한다.
// 실행: API 키 없이 서버를 켠 뒤(가짜 응답 모드) `node --test lib/server/__tests__/commentsMock.test.mjs`
//       (주소를 바꾸려면 BASE_URL, 기본 http://localhost:3000)
import { test } from 'node:test';
import assert from 'node:assert/strict';

const BASE = process.env.BASE_URL ?? 'http://localhost:3000';

let ipSeq = 0;
async function recommend(text) {
  const res = await fetch(`${BASE}/api/recommend`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.9.0.${++ipSeq}` },
    body: JSON.stringify({ text, emotion: 'tired', direction: 'rest', my_ott: [] }),
  });
  return res.json();
}

test('보통 문장: 한줄평 3개, 2~40자, 표정 값', async () => {
  const json = await recommend('오늘 너무 지쳤어');
  assert.equal(json.ok, true, `오류 응답: ${json.error}`);
  const list = json.movie.comments;
  assert.ok(Array.isArray(list), 'comments 없음');
  assert.equal(list.length, 3);
  for (const c of list) {
    assert.equal(typeof c.id, 'number');
    assert.ok(c.body.length >= 2 && c.body.length <= 40, `길이: ${c.body}`);
    assert.ok(['bad', 'okay', 'good'].includes(c.mood));
  }
  assert.deepEqual(json.movie.comment_counts, { bad: 1, okay: 3, good: 8 });
});

test('"테스트:no_notes": 빈 배열 (화면이 첫 한줄평 안내)', async () => {
  const json = await recommend('테스트:no_notes');
  assert.equal(json.ok, true);
  assert.deepEqual(json.movie.comments, []);
  assert.deepEqual(json.movie.comment_counts, { bad: 0, okay: 0, good: 0 });
});

test('"테스트:no_db": 칸 없음 (화면이 칸 숨김)', async () => {
  const json = await recommend('테스트:no_db');
  assert.equal(json.ok, true);
  assert.equal(json.movie.comments, undefined);
});
