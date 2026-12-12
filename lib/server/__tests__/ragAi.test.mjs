// 추천 RAG의 AI 호출 두 개(문장 나누기, 후보 중 고르기)가 이상한 답에도 약속한 모양을 지키는지 확인하는 테스트. 실제 OpenAI는 부르지 않는다.
// 실행: node --import ./lib/server/__tests__/register.mjs --test lib/server/__tests__/ragAi.test.mjs
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { installFakeFetch } from "./fakeFetch.mjs";
import { AiError, BudgetError } from "../openai.ts";
import { pickRanked, SKIP_REASON_FALLBACK, splitText } from "../ragAi.ts";

const OPENAI = "https://api.openai.com/v1/chat/completions";
/** OpenAI가 이 내용을 답했다고 흉내 낸다. 문자열이면 그대로(JSON이 아닌 답), 객체면 JSON으로 */
const answers = (content) => ({ match: (u) => u === OPENAI, reply: () => Response.json({ choices: [{ message: { content: typeof content === "string" ? content : JSON.stringify(content) } }] }) });
const TEXT = "지난달에 엄마가 돌아가셨어";

let fake;
beforeEach(() => { process.env.OPENAI_API_KEY = "test-key"; });
afterEach(() => { fake?.restore(); fake = undefined; delete process.env.OPENAI_API_KEY; });

test("나누기: AI가 준 감정 문장·경험 문장·조심할 상황을 그대로 돌려준다", async () => {
  fake = installFakeFetch([answers({ feel: "엄마를 잃어 슬프다.", situation: "어머니가 돌아가셨다.", care: [2] })]);
  assert.deepEqual(await splitText(TEXT, "sad", 1000), { feel: "엄마를 잃어 슬프다.", situation: "어머니가 돌아가셨다.", care: [2], failed: false });
  // 사용자 문장과 화면에서 정해진 감정을 같이 준다
  const sent = fake.calls[0].body.messages[1].content;
  assert.ok(sent.includes(TEXT) && sent.includes("sad"));
});

test("나누기: 경험이 없거나 빈 문장이면 null", async () => {
  fake = installFakeFetch([answers({ feel: "우울하다.", situation: "  ", care: [] })]);
  assert.equal((await splitText("그냥 우울해", "sad", 1000)).situation, null);
  fake.restore();
  fake = installFakeFetch([answers({ feel: "우울하다." })]);
  assert.deepEqual(await splitText("그냥 우울해", "sad", 1000), { feel: "우울하다.", situation: null, care: [], failed: false });
});

test("나누기: 조심할 상황은 1~7 정수만 받는다", async () => {
  fake = installFakeFetch([answers({ feel: "외롭다.", situation: null, care: [5, 9, "x", 0, 5.5, 5] })]);
  assert.deepEqual((await splitText("반 애들이 나만 빼고 놀아", "lonely", 1000)).care, [5]);
});

test("나누기: 형식을 어기거나 늦으면 원문을 감정·경험 양쪽에 쓰고 계속한다", async () => {
  const fallback = { feel: TEXT, situation: TEXT, care: [], failed: true };
  for (const bad of ["JSON이 아닌 답", { situation: "감정 문장이 없음" }, { feel: "", situation: "빈 감정" }, { feel: 3 }]) {
    fake = installFakeFetch([answers(bad)]);
    assert.deepEqual(await splitText(TEXT, "sad", 1000), fallback, JSON.stringify(bad));
    fake.restore();
  }
  fake = installFakeFetch([{ match: (u) => u === OPENAI, reply: (_u, init) => new Promise((_, rej) => setTimeout(() => rej(init.signal.reason), 100)) }]);
  assert.deepEqual(await splitText(TEXT, "sad", 30), fallback);
});

test("나누기: 충전금이 떨어진 것은 덮지 않고 위로 알린다", async () => {
  fake = installFakeFetch([{ match: (u) => u === OPENAI, reply: () => new Response('{"error":{"code":"insufficient_quota"}}', { status: 429 }) }]);
  await assert.rejects(splitText(TEXT, "sad", 1000), BudgetError);
});

const movies = Array.from({ length: 4 }, (_, i) => ({ title: `영화${i + 1}`, year: 2020, situation: `상황${i + 1}`, character_feel: `인물감정${i + 1}`, after_feel: `여운${i + 1}` }));
const input = { feel: "엄마를 잃어 슬프다.", situation: "어머니가 돌아가셨다.", emotion: "sad", directionAsk: "지금 기분에 공감하며 곁에 머무는 영화", movies };
const rank = (n, tag = "") => ({ n, pick_reason: `추천${tag}${n}`, skip_reason: `무거운 이야기라 쉬기엔 버거워요${tag}${n}` });
const skip = (n) => `무거운 이야기라 쉬기엔 버거워요${n}`;

test("고르기: AI에게는 나눈 문장과 후보의 프로필 글 3종만 준다", async () => {
  fake = installFakeFetch([answers({ message: "곁에 있어 줄게요.", ranked: [rank(2), rank(1)] })]);
  const out = await pickRanked(input, 1000);
  const sent = JSON.stringify(fake.calls[0].body.messages);
  for (const part of ["엄마를 잃어 슬프다.", "어머니가 돌아가셨다.", "영화3", "상황3", "인물감정3", "여운3", "지금 기분에 공감하며 곁에 머무는 영화"]) assert.ok(sent.includes(part), part);
  assert.equal(out.message, "곁에 있어 줄게요.");
  assert.deepEqual(out.ranked, [{ index: 1, pick_reason: "추천2", skip_reason: skip(2), skip_replaced: null }, { index: 0, pick_reason: "추천1", skip_reason: skip(1), skip_replaced: null }]);
});

test("고르기: 겹치는 번호·목록에 없는 번호는 버리고, 글자로 쓴 번호는 숫자로 읽는다", async () => {
  fake = installFakeFetch([answers({ message: "m", ranked: [rank(3), rank(3, "두번째"), rank("2"), rank(99), rank(0), rank(1.5), { n: 4 }] })]);
  const out = await pickRanked(input, 1000);
  assert.deepEqual(out.ranked.map((r) => r.index), [2, 1]); // 이유 문장이 없는 4번도 버린다
  assert.equal(out.ranked[0].pick_reason, "추천3"); // 겹치면 앞의 것
});

test("고르기: 쓸 수 있는 답이 하나도 없으면 AiError", async () => {
  for (const bad of [{ message: "m", ranked: [rank(99)] }, { message: "m", ranked: "없음" }, { ranked: [rank(1)] }, "JSON이 아닌 답"]) {
    fake = installFakeFetch([answers(bad)]);
    await assert.rejects(pickRanked(input, 1000), AiError, JSON.stringify(bad));
    fake.restore();
  }
});

test("고르기: 늦으면 AiError(timeout), 충전금이 떨어지면 BudgetError", async () => {
  fake = installFakeFetch([{ match: (u) => u === OPENAI, reply: (_u, init) => new Promise((_, rej) => setTimeout(() => rej(init.signal.reason), 100)) }]);
  await assert.rejects(pickRanked(input, 30), (e) => e instanceof AiError && e.message === "timeout");
  fake.restore();
  fake = installFakeFetch([{ match: (u) => u === OPENAI, reply: () => new Response("billing", { status: 402 }) }]);
  await assert.rejects(pickRanked(input, 1000), BudgetError);
});

test("고르기: AI가 번호와 제목을 다르게 답하면 제목을 믿고, 목록에 없는 제목이면 버린다", async () => {
  // 실제 요청에서 AI가 번호를 헷갈려 다른 영화의 이유를 붙인 일이 있었다. 이유는 방금 쓴 제목을 따라가므로 제목 쪽을 믿는다
  fake = installFakeFetch([answers({ message: "m", ranked: [
    { n: 1, title: "영화3", pick_reason: "3번 영화의 추천 이유", skip_reason: "3번 영화의 탈락 이유" },
    { n: 2, title: "영화2", pick_reason: "추천2", skip_reason: "탈락2" },
    { n: 4, title: "목록에 없는 영화", pick_reason: "x", skip_reason: "x" },
    { n: 1, pick_reason: "제목 없이 번호만", skip_reason: "탈락1" },
  ] })]);
  const out = await pickRanked(input, 1000);
  assert.deepEqual(out.ranked.map((r) => r.index), [2, 1, 0]);
  assert.equal(out.ranked[0].pick_reason, "3번 영화의 추천 이유");
  // AI에게 제목도 함께 적으라고 시킨다
  assert.ok(fake.calls[0].body.messages[0].content.includes('"title"'));
});

test("고르기: AI가 제목에 연도를 붙이거나 띄어쓰기·문장부호를 다르게 적어도 같은 영화로 알아본다", async () => {
  // 후보 목록을 "1. 제목 (연도)"로 보여 주므로 AI가 "영화2 (2020)"처럼 그대로 따라 적는다. 이걸 못 알아봐 추천이 전부 실패한 적이 있다
  const list = { ...input, movies: [{ ...movies[0], title: "쿠스코? 쿠스코!" }, { ...movies[1], title: "토르: 라그나로크" }, movies[2]] };
  fake = installFakeFetch([answers({ message: "m", ranked: [
    { n: 1, title: "쿠스코? 쿠스코! (2020)", pick_reason: "a", skip_reason: "b" },
    { n: 2, title: "토르 라그나로크", pick_reason: "a", skip_reason: "b" },
    { n: 3, title: " 영화3(2020) ", pick_reason: "a", skip_reason: "b" },
  ] })]);
  assert.deepEqual((await pickRanked(list, 1000)).ranked.map((r) => r.index), [0, 1, 2]);
});

test("고르기: 탈락 이유가 기준(길이·제목·글에 없는 사실)을 어기면 다시 묻지 않고 기본 문구로 바꾸고, 원래 문장은 skip_replaced에 남긴다", async () => {
  const ok = { skip_reason: "모험이 길어 머리 비우기엔 바빠요" };
  const bad = [
    {}, // 탈락 이유가 없음(2번째 영화)
    { skip_reason: "상영 시간이 길어서 지금은 지칠 수 있어요" }, // 글에 없는 사실
    { skip_reason: "잔잔하고 조용한 이야기가 길게 이어져서 오늘처럼 쉬고 싶은 날엔 조금 늘어질 것 같아요" }, // 45자 초과
    { skip_reason: "영화5는 잔잔해서 오늘은 늘어질 것 같아요" }, // 제목이 들어감(5번째 영화 자기 제목)
  ];
  const list = { ...input, movies: Array.from({ length: 5 }, (_, i) => ({ ...movies[0], title: `영화${i + 1}` })) };
  fake = installFakeFetch([answers({ message: "m", ranked: [{ n: 1, pick_reason: "p", ...ok }, ...bad.map((b, i) => ({ n: i + 2, pick_reason: "p", ...b }))] })]);
  const out = await pickRanked(list, 1000);
  assert.equal(out.ranked.length, 5); // 탈락 이유 때문에 영화를 버리지 않는다
  assert.deepEqual(out.ranked[0], { index: 0, pick_reason: "p", skip_reason: ok.skip_reason, skip_replaced: null });
  for (const [i, b] of bad.entries()) {
    assert.equal(out.ranked[i + 1].skip_reason, SKIP_REASON_FALLBACK, JSON.stringify(b));
    if (b.skip_reason) assert.ok(out.ranked[i + 1].skip_replaced.endsWith(b.skip_reason));
  }
});

test("고르기: 탈락 이유는 '사용자가 원하는 것(고른 방향)에 비춰 덜 맞는 까닭'으로 묻고, 1위와 견주게 하지 않는다", async () => {
  // 11/30 동훈 결정(B′): "1위와 견줘"는 감정을 기준으로 고른 방향을 단점으로 쓰거나(22%), "1위보다"는 1위 내용을 끌어왔다(10~11%, 금지 한 줄로도 안 줄었음).
  fake = installFakeFetch([answers({ message: "m", ranked: [rank(1)] })]);
  await pickRanked(input, 1000);
  const system = fake.calls[0].body.messages[0].content;
  assert.ok(system.includes("사용자가 원하는 것에 비춰 이 영화가 덜 맞는 까닭"));
  for (const gone of ["1위 영화와 견줘", "1위보다", "skip_user", "절대", "참고 예", "나쁜 예"]) assert.ok(!system.includes(gone), gone);
});

test("고르기: 리뷰·평판을 말하는 탈락 이유(호불호·취향을 탈·평이 있·전편보다)는 기본 문구로 바꾸고, '정체를 숨기는' 같은 설정 소개는 통과시킨다", async () => {
  // 11/30 실험: 프로필 글의 댓글 요약이 그대로 새어 "호불호가 극명하게 갈려요" 같은 문장이 나왔고,
  // 결말 낱말 "정체를"은 〈화이트 칙스〉 "정체를 숨기고 잠입" 같은 설정 소개만 잡았다(3번 실험 모두 오탐)
  const ok = ["정체를 숨기고 잠입하는 긴장감이 있어 쉬기엔 덜 맞아요", "취향 저격 소동이지만 쉬기엔 분주해요"];
  const bad = ["호불호가 극명하게 갈릴 수 있어요", "웃음이 취향을 탈 수 있어요", "황당한 웃음이라 취향을 타요", "아쉽다는 평이 있어요", "전편보다 신선함이 덜해요"];
  const list = { ...input, movies: Array.from({ length: 7 }, (_, i) => ({ ...movies[0], title: `영화${i + 1}` })) };
  fake = installFakeFetch([answers({ message: "m", ranked: [...ok, ...bad].map((t, i) => ({ n: i + 1, pick_reason: "p", skip_reason: t })) })]);
  const out = await pickRanked(list, 1000);
  for (const [i, t] of ok.entries()) assert.equal(out.ranked[i].skip_reason, t, t);
  for (const [i, t] of bad.entries()) {
    assert.equal(out.ranked[ok.length + i].skip_reason, SKIP_REASON_FALLBACK, t);
    assert.ok(out.ranked[ok.length + i].skip_replaced.startsWith("[meta]"), out.ranked[ok.length + i].skip_replaced);
  }
});

test("고르기: 탈락 이유에 '지금은'·'오늘은'이 되풀이되면 두 번째부터 그 낱말만 지운다", async () => {
  // 11/29 실제 요청: 다섯 문장이 모두 "지금은 …"으로 이어져 어색했다
  const s = (reason) => ({ skip_reason: reason });
  fake = installFakeFetch([answers({ message: "m", ranked: [
    { n: 1, pick_reason: "p", ...s("우정 갈등이 있어 지금은 웃기엔 답답해요") },
    { n: 2, pick_reason: "p", ...s("악당 음모가 있어 지금은 가볍게 웃기 어려워요") },
    { n: 3, pick_reason: "p", ...s("여운이 무거워 오늘은 쉬기 어려워요") },
    { n: 4, pick_reason: "p", ...s("긴장이 계속돼서 편히 웃긴 어려워요") },
  ] })]);
  const out = await pickRanked(input, 1000);
  assert.deepEqual(out.ranked.map((r) => r.skip_reason), [
    "우정 갈등이 있어 지금은 웃기엔 답답해요",
    "악당 음모가 있어 가볍게 웃기 어려워요",
    "여운이 무거워 쉬기 어려워요",
    "긴장이 계속돼서 편히 웃긴 어려워요",
  ]);
});

test("고르기: 마음이 약한 감정이면 폭행·학대가 드러나는 영화를 고르지 말라는 한 줄을 더하고, 아니면 더하지 않는다", async () => {
  // 11/29: 태그로는 〈빈집〉과 〈신데렐라〉가 똑같이 "학대 중심"이라 AI가 글을 읽고 거르게 했다
  for (const [emotion, want] of [["lonely", true], ["sad", true], ["happy", false], ["angry", false]]) {
    fake = installFakeFetch([answers({ message: "m", ranked: [rank(1)] })]);
    await pickRanked({ ...input, emotion }, 1000);
    assert.equal(fake.calls[0].body.messages[1].content.includes("폭행·학대"), want, emotion);
    fake.restore();
  }
});

test("고르기: 다른 뜻의 낱말('배우는', '수상한')은 탈락 이유 검사에 걸리지 않는다", async () => {
  // 리뷰 지적(11/29): 금지어 "배우"·"수상"이 "배우는 이야기"·"수상한 분위기"에 걸렸다
  const ok = ["긴장이 이어져 쉬려는 마음엔 안 어울려요", "서로 배우는 이야기라 웃기엔 잔잔해요", "수상한 분위기가 길어 쉬기엔 무거워요"];
  const bad = ["배우의 연기는 좋지만 쉬기엔 무거워요", "수상작이지만 지금 웃기엔 무거워요"];
  const list = { ...input, movies: Array.from({ length: 5 }, (_, i) => ({ ...movies[0], title: `영화${i + 1}` })) };
  fake = installFakeFetch([answers({ message: "m", ranked: [...ok, ...bad].map((t, i) => ({ n: i + 1, pick_reason: "p", skip_reason: t })) })]);
  const out = await pickRanked(list, 1000);
  for (const [i, t] of ok.entries()) assert.equal(out.ranked[i].skip_reason, t, t);
  for (const [i, t] of bad.entries()) assert.equal(out.ranked[ok.length + i].skip_reason, SKIP_REASON_FALLBACK, t);
});

test("고르기: 탈락 이유에 결말·죽음을 드러내는 낱말이 있으면 기본 문구로 바꾼다(내용 미리 알려 주기 막기)", async () => {
  // 11/30 QA: 〈스타 이즈 본〉 "사랑의 몰락", 〈올빼미〉 "세자의 죽음이 주는 충격"처럼 프로필 글의 결말이 탈락 이유로 새어 나왔다
  const bad = ["세자의 죽음이 주는 충격이 강하게 남아요", "사랑의 몰락이 함께 중심에 놓여 있어요", "결말의 반전이 커서 쉬기엔 무거워요", "주인공이 숨지는 장면이 먹먹해요"];
  const good = "모험이 길어 머리 비우기엔 바빠요";
  const list = { ...input, movies: Array.from({ length: 6 }, (_, i) => ({ ...movies[0], title: `영화${i + 1}` })) };
  fake = installFakeFetch([answers({ message: "m", ranked: [{ n: 1, pick_reason: "p", skip_reason: "" }, ...[good, ...bad].map((t, i) => ({ n: i + 2, pick_reason: "p", skip_reason: t }))] })]);
  const out = await pickRanked(list, 1000);
  assert.equal(out.ranked[1].skip_reason, good);
  for (const r of out.ranked.slice(2)) assert.equal(r.skip_reason, SKIP_REASON_FALLBACK, r.skip_replaced);
});

// 12/12 태오: "가볍게 볼 거예요" → "그냥 골라 주세요"에 "많이 지치셨겠어요"가 나왔다. 화면이 자리만 채운 감정(지침)을 AI가 진짜로 읽었다
test("감정을 못 읽은 요청: 자리만 채운 감정을 AI에게 감정으로 알려 주지 않는다", async () => {
  fake = installFakeFetch([answers({ message: "m", ranked: [rank(1)] })]);
  await pickRanked({ ...input, feel: "가볍게 보고 싶다.", situation: null, emotion: "tired", emotionRead: false, direction: "laugh" }, 1000);
  const user = fake.calls[0].body.messages.at(-1).content;
  assert.ok(user.includes("사용자의 감정: 드러나지 않음"), user);
  assert.ok(!user.includes("tired"), "자리 채운 감정이 새어 나갔다");
  // 감정을 못 읽은 화면에서 실제로 본 칩 문구를 알려 준다(감정별 칩이 아니라 공통 칩 넷)
  assert.ok(user.includes('사용자가 고른 말: "웃고 싶어요"'), user);
  assert.ok(user.includes('"아무 생각 없이 쉬고 싶어요", "다른 데 푹 빠지고 싶어요", "힘을 얻고 싶어요"'), user);
  // 감정을 읽은 요청은 그대로다
  fake.restore();
  fake = installFakeFetch([answers({ message: "m", ranked: [rank(1)] })]);
  await pickRanked({ ...input, emotion: "tired", direction: "rest" }, 1000);
  assert.ok(fake.calls[0].body.messages.at(-1).content.includes("(tired)"));
});

test("감정을 못 읽은 요청: 문장 나누기에도 감정 자리에 '드러나지 않음'을 준다", async () => {
  fake = installFakeFetch([answers({ feel: "가볍게 보고 싶다.", situation: null, care: [] })]);
  await splitText("가볍게 볼 거예요", null, 1000);
  assert.ok(fake.calls[0].body.messages.at(-1).content.endsWith("감정: 드러나지 않음"));
});

// 12/12 태오: "그냥 골라 주세요"를 눌렀는데 "웃고 싶은 마음에 딱 맞는…"이 나왔다. 화면이 대신 정한 방향을 AI에게 "사용자가 고른 말"로 알려 준 탓이다
test("그냥 골라 주세요: 대신 정한 방향을 사용자가 고른 말로 알려 주지 않는다", async () => {
  fake = installFakeFetch([answers({ message: "m", ranked: [rank(1)] })]);
  await pickRanked({ ...input, emotion: "tired", direction: "rest", skipped: true }, 1000);
  const user = fake.calls[0].body.messages.at(-1).content;
  assert.ok(!user.includes("사용자가 고른 말"), user);
  assert.ok(user.includes('"그냥 골라 주세요"를 눌렀다'), user);
  assert.ok(user.includes('대신 정한 방향: "아무 생각 없이 쉬고 싶어요"'), user);
  assert.ok(fake.calls[0].body.messages[0].content.includes("대신 골라 봤다는 뜻"));
});
