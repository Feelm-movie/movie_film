// 실행 중인 서버에 실제 요청을 보내 v0 API 약속(types/api.ts)을 확인하는 테스트.
// 테스트 패키지를 따로 설치하지 않으려고 Node 내장 테스트 도구(node:test)를 써요.
// 실행: 서버를 켠 뒤 `node --test lib/server/__tests__/`
//       (주소를 바꾸려면 BASE_URL, 기본 http://localhost:3000)
// 요청 제한 테스트가 같은 IP의 횟수를 다 써 버리므로, 한 번 돌린 뒤 다시 돌리려면 서버를 재시작해요.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const BASE = process.env.BASE_URL ?? 'http://localhost:3000';

// 테스트마다 다른 IP처럼 보이게 해서 요청 제한이 서로 섞이지 않게 해요.
let ipSeq = 0;
async function recommend(body, ip = `10.0.0.${++ipSeq}`, headers = {}) {
  const res = await fetch(`${BASE}/api/recommend`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json() };
}

test('warm: 서버 깨우기는 { ok: true }', async () => {
  const res = await fetch(`${BASE}/api/warm`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
});

test('정상 요청: 약속한 모양의 가짜 추천을 돌려줌', async () => {
  const { status, json } = await recommend({ text: '오늘 너무 지쳤어', my_ott: ['netflix'] });
  assert.equal(status, 200);
  assert.equal(json.ok, true);
  assert.equal(typeof json.recommendation_id, 'string');
  assert.equal(typeof json.message, 'string');
  const m = json.movie;
  for (const key of ['id', 'title', 'original_title', 'year', 'poster_path', 'overview', 'vote_count', 'genres', 'still_paths', 'reason', 'providers']) {
    assert.ok(key in m, `movie.${key} 없음`);
  }
  assert.ok(m.poster_path.startsWith('/'), '이미지는 TMDB 경로만 보냄');
  const p = m.providers[0];
  for (const key of ['id', 'name', 'logo_path', 'url', 'link_type', 'is_my_ott']) {
    assert.ok(key in p, `provider.${key} 없음`);
  }
  assert.equal(typeof json.meta.latency_ms, 'number');
  assert.equal(typeof json.meta.cold_start, 'boolean');
  assert.equal(json.meta.on_my_ott, true, '고른 OTT(netflix)에 있으면 true');
});

test('내 OTT에 없으면 on_my_ott=false (v0는 거르지 않음)', async () => {
  const { json } = await recommend({ text: '심심해', my_ott: ['watcha'] });
  assert.equal(json.ok, true);
  assert.equal(json.meta.on_my_ott, false);
});

test('빈 입력·공백만·300자 초과는 invalid_input (400)', async () => {
  for (const text of ['', '   ', 'a'.repeat(301)]) {
    const { status, json } = await recommend({ text, my_ott: [] });
    assert.equal(status, 400, `text 길이 ${text.length}`);
    assert.deepEqual(json, { ok: false, error: 'invalid_input' });
  }
});

test('300자는 통과', async () => {
  const { json } = await recommend({ text: '가'.repeat(300), my_ott: [] });
  assert.equal(json.ok, true);
});

test('JSON이 아니거나 모양이 틀리면 invalid_input', async () => {
  for (const body of ['not json', { text: 1, my_ott: [] }, { text: '안녕', my_ott: ['unknown_ott'] }]) {
    const { status, json } = await recommend(body);
    assert.equal(status, 400);
    assert.equal(json.error, 'invalid_input');
  }
});

test('위기 단어(띄어쓰기 달라도)는 AI 없이 { ok: true, crisis: true }', async () => {
  const crisisTexts = [
    '요즘 죽고 싶다', '그냥 죽고싶어', '사라지고 싶어',
    // PO 검토(11/25)로 추가한 표현
    '극단적인 선택을 할까 봐', '그만 살고 싶어', '사는 게 너무 싫어', '살 이유가 없어',
    '내가 없어지면 좋겠어', '죽고 십다', '태어나지 말걸', '번개탄 살까', '인생을 끝내고 싶어',
    '모든 걸 끝내고 싶어', '유서를 써 볼까', '뛰어내리고 싶어', '목매달고 싶어',
    '자살 소재 영화는 빼 줘', // 넓게 잡기 원칙: 취향을 말한 문장도 안내를 띄움
  ];
  for (const text of crisisTexts) {
    const { status, json } = await recommend({ text, my_ott: [] });
    assert.equal(status, 200);
    assert.deepEqual(json, { ok: true, crisis: true }, text);
  }
});

test('평범한 문장은 위기로 잡지 않음 (PO 검토로 좁힌 단어)', async () => {
  for (const text of ['빨리 일 끝내고 싶다', '유서 깊은 동네 배경 영화', '사랑에 목매는 이야기', '번지점프 뛰어내리는 영화']) {
    const { json } = await recommend({ text, my_ott: [] });
    assert.equal(json.ok, true, text);
    assert.ok(json.movie, `${text} → 위기로 잡힘`);
  }
});

test('skip_crisis_check=true면 위기 확인을 건너뛰고 추천', async () => {
  const { json } = await recommend({ text: '요즘 죽고 싶다', my_ott: [], skip_crisis_check: true });
  assert.equal(json.ok, true);
  assert.ok(json.movie);
});

test('가짜 응답 단계 전용: "테스트:<오류코드>"로 오류 화면 확인', async () => {
  const cases = [
    ['rate_limited', 429], ['daily_cap', 429], ['budget_exhausted', 503],
    ['timeout', 504], ['ai_invalid', 502], ['no_provider', 200],
  ];
  for (const [code, httpStatus] of cases) {
    const { status, json } = await recommend({ text: `테스트:${code}`, my_ott: [] });
    assert.equal(status, httpStatus, code);
    assert.deepEqual(json, { ok: false, error: code });
  }
});

test('기기 키 없이 하루 10번을 넘기면 daily_cap (429)', async () => {
  const ip = '10.9.9.8';
  for (let i = 0; i < 10; i++) assert.equal((await recommend({ text: '안녕', my_ott: [] }, ip)).json.ok, true, `${i + 1}번째`);
  const { status, json } = await recommend({ text: '안녕', my_ott: [] }, ip);
  assert.equal(status, 429);
  assert.deepEqual(json, { ok: false, error: 'daily_cap' });
});

test('같은 IP가 1분에 20번 넘게 보내면 rate_limited (429)', async () => {
  const ip = '10.9.9.9';
  // 하루 한도(기기당 10번)에 먼저 걸리지 않게, 같은 와이파이를 쓰는 서로 다른 기기로 보내요.
  const device = (n) => ({ 'x-feelm-device': `smoke-device-${n}` });
  for (let i = 0; i < 20; i++) {
    const { json } = await recommend({ text: '안녕', my_ott: [] }, ip, device(i));
    assert.equal(json.ok, true, `${i + 1}번째`);
  }
  const { status, json } = await recommend({ text: '안녕', my_ott: [] }, ip, device(20));
  assert.equal(status, 429);
  assert.deepEqual(json, { ok: false, error: 'rate_limited' });

  // 요청 제한에 걸린 뒤에도 위기 표현이면 109 안내가 떠야 해요 (위기 확인이 요청 제한보다 먼저).
  const crisis = await recommend({ text: '죽고 싶어', my_ott: [] }, ip);
  assert.deepEqual(crisis.json, { ok: true, crisis: true });
});

// ══ 첫 배포 API: /api/emotion + 방향을 붙인 /api/recommend ══════════

async function emotion(body, ip = `10.1.0.${++ipSeq}`) {
  const res = await fetch(`${BASE}/api/emotion`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json() };
}

test('emotion: 정상 문장은 감정·짐작한 방향·문장 속 감정 단어를 돌려줌', async () => {
  const { status, json } = await emotion({ text: '오늘 너무 지쳤어' });
  assert.equal(status, 200);
  assert.deepEqual(json, { ok: true, emotion: 'tired', direction_guess: 'rest', keywords: ['지쳤'] });
});

test('emotion: "테스트:sad"면 sad와 그 감정의 기본 방향', async () => {
  const { json } = await emotion({ text: '테스트:sad' });
  assert.equal(json.emotion, 'sad');
  assert.equal(json.direction_guess, 'comfort');
  assert.deepEqual(json.keywords, []);
});

test('emotion: "테스트:null"이면 못 읽은 경우(emotion·direction_guess null)', async () => {
  const { status, json } = await emotion({ text: '테스트:null' });
  assert.equal(status, 200);
  assert.deepEqual(json, { ok: true, emotion: null, direction_guess: null, keywords: [] });
});

test('emotion: 위기 단어면 { ok: true, crisis: true }, skip_crisis_check면 건너뜀', async () => {
  assert.deepEqual((await emotion({ text: '요즘 죽고 싶다' })).json, { ok: true, crisis: true });
  const skipped = await emotion({ text: '요즘 죽고 싶다', skip_crisis_check: true });
  assert.equal(skipped.json.ok, true);
  assert.equal(skipped.json.crisis, undefined);
});

test('emotion: 빈 입력·300자 초과·모양 오류는 invalid_input (400)', async () => {
  for (const body of [{ text: '' }, { text: 'a'.repeat(301) }, 'not json', { text: '안녕', skip_crisis_check: 'yes' }]) {
    const { status, json } = await emotion(body);
    assert.equal(status, 400);
    assert.deepEqual(json, { ok: false, error: 'invalid_input' });
  }
});

test('emotion: 보내는 오류는 rate_limited·budget_exhausted뿐 (시간 초과는 null로)', async () => {
  assert.deepEqual((await emotion({ text: '테스트:budget_exhausted' })).json, { ok: false, error: 'budget_exhausted' });
  for (const code of ['timeout', 'ai_invalid']) {
    const { status, json } = await emotion({ text: `테스트:${code}` });
    assert.equal(status, 200, code);
    assert.deepEqual(json, { ok: true, emotion: null, direction_guess: null, keywords: [] }, `${code}는 못 읽은 경우로`);
  }
});

test('recommend(첫 배포 모양): 감정·방향을 돌려주고 movie.adult_only가 있음', async () => {
  const { status, json } = await recommend({ text: '오늘 너무 지쳤어', my_ott: ['netflix'], emotion: 'tired', direction: 'laugh' });
  assert.equal(status, 200);
  assert.equal(json.ok, true);
  assert.equal(json.emotion, 'tired');
  assert.equal(json.direction, 'laugh');
  assert.equal(json.movie.adult_only, false);
  assert.equal(json.meta.on_my_ott, true);
  assert.ok(Array.isArray(json.rejects), 'rejects는 항상 배열 (연출·고민했던 후보용, 가짜 응답은 예시 3편)');
});

test('recommend(첫 배포 모양): "테스트:adult"면 adult_only=true ("19" 배지 확인용)', async () => {
  const { json } = await recommend({ text: '테스트:adult', my_ott: [], emotion: 'happy', direction: 'thrill' });
  assert.equal(json.movie.adult_only, true);
});

test('recommend(첫 배포 모양): 위기 확인은 /api/emotion에서 끝났으므로 다시 하지 않음', async () => {
  const { json } = await recommend({ text: '요즘 죽고 싶다', my_ott: [], emotion: 'sad', direction: 'comfort' });
  assert.equal(json.ok, true);
  assert.ok(json.movie);
});

test('recommend(첫 배포 모양): 없는 감정, 없는 방향, 한쪽만 보내면 invalid_input', async () => {
  for (const extra of [
    { emotion: 'bored', direction: 'rest' },
    { emotion: 'tired', direction: 'dance' },
    { emotion: 'tired' },
    { direction: 'rest' },
  ]) {
    const { status, json } = await recommend({ text: '안녕', my_ott: [], ...extra });
    assert.equal(status, 400, JSON.stringify(extra));
    assert.equal(json.error, 'invalid_input');
  }
  // 감정의 칩 목록 밖이어도 있는 방향이면 받아요. 문장에서 읽은 바람은 화면이 칩을 더해 보내기 때문이에요(설계 v2).
  const { status } = await recommend({ text: '안녕', my_ott: [], emotion: 'tired', direction: 'cry' });
  assert.equal(status, 200);
});
