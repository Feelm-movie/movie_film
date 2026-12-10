// AI 사용량 기록과 측정용 응답 저장(aiUsage.ts)을 확인하는 테스트. 실제 OpenAI·Gateway는 부르지 않는다.
// 실행: node --import ./lib/server/__tests__/register.mjs --test lib/server/__tests__/aiUsage.test.mjs
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { installFakeFetch } from "./fakeFetch.mjs";
import { AiError, chatJson } from "../openai.ts";
import { embedTexts } from "../embed.ts";
import { replayEnabled, USAGE_PREFIX } from "../aiUsage.ts";

const OPENAI = "https://api.openai.com/v1/chat/completions";
const GATEWAY = "https://ai-gateway.vercel.sh/v1/embeddings";
const SYSTEM = "지시문-비밀-표시";
const TEXT = "지난달에 엄마가 돌아가셨어";
const USAGE = { prompt_tokens: 812, completion_tokens: 96, total_tokens: 908, prompt_tokens_details: { cached_tokens: 640 }, completion_tokens_details: { reasoning_tokens: 32 } };
const chatReply = (content, usage = USAGE) => ({ match: (u) => u === OPENAI, reply: () => Response.json({ choices: [{ message: { content: JSON.stringify(content) } }], ...(usage ? { usage } : {}) }) });
const vec512 = (head) => [...head, ...Array(512 - head.length).fill(0)];

let fake;
let dir;
let logs;
let originalLog;
const saved = {};
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "feelm-replay-"));
  for (const k of ["AI_REPLAY_DIR", "VERCEL", "OPENAI_API_KEY", "AI_GATEWAY_API_KEY"]) { saved[k] = process.env[k]; delete process.env[k]; }
  process.env.OPENAI_API_KEY = "test-key";
  process.env.AI_GATEWAY_API_KEY = "test-key";
  logs = [];
  originalLog = console.log;
  console.log = (...args) => { logs.push(args.join(" ")); };
});
afterEach(() => {
  console.log = originalLog;
  fake?.restore();
  fake = undefined;
  fs.rmSync(dir, { recursive: true, force: true });
  for (const k of Object.keys(saved)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
});
const files = () => (fs.existsSync(dir) ? fs.readdirSync(dir) : []);
/** 사용량 기록 줄만 골라 JSON으로 읽는다 */
const usageLines = () => logs.filter((l) => l.startsWith(`${USAGE_PREFIX} `)).map((l) => JSON.parse(l.slice(USAGE_PREFIX.length + 1)));

test("사용량: 이름표·모델·토큰 수·걸린 시간이 JSON 한 줄로 남는다", async () => {
  fake = installFakeFetch([chatReply({ feel: "슬프다" })]);
  await chatJson("rag.split", SYSTEM, TEXT, 300, 1000, "none");
  const lines = usageLines();
  assert.equal(lines.length, 1);
  const { ms, model, ...rest } = lines[0];
  assert.deepEqual(rest, { name: "rag.split", in: 812, out: 96, cached: 640, reasoning: 32 });
  assert.equal(typeof model, "string");
  assert.ok(Number.isInteger(ms) && ms >= 0);
});

test("사용량: 기록 어디에도 지시문·사용자 문장·AI의 답이 들어가지 않는다", async () => {
  fake = installFakeFetch([chatReply({ feel: "AI가-쓴-답" })]);
  await chatJson("emotion.read", SYSTEM, TEXT, 400, 1000);
  const all = logs.join("\n");
  assert.ok(all.includes(USAGE_PREFIX));
  for (const secret of [SYSTEM, TEXT, "엄마", "AI가-쓴-답", "test-key"]) assert.ok(!all.includes(secret), secret);
  assert.deepEqual(Object.keys(usageLines()[0]).sort(), ["cached", "in", "model", "ms", "name", "out", "reasoning"]);
});

test("사용량: 응답에 usage가 없어도 멈추지 않고 이름·시간만 남긴다", async () => {
  fake = installFakeFetch([chatReply({ ok: 1 }, null)]);
  assert.deepEqual(await chatJson("pick.fallback", SYSTEM, TEXT, 100, 1000), { ok: 1 });
  const line = usageLines()[0];
  assert.equal(line.name, "pick.fallback");
  assert.equal(line.in, undefined);
});

test("사용량: 형식이 깨져 버려진 답도 토큰 값은 나갔으므로 남긴다. 실패한 호출(HTTP 오류)은 남기지 않는다", async () => {
  fake = installFakeFetch([{ match: (u) => u === OPENAI, reply: () => Response.json({ choices: [{ message: { content: "JSON이 아님" } }], usage: USAGE }) }]);
  await assert.rejects(chatJson("rag.pick", SYSTEM, TEXT, 100, 1000), AiError);
  assert.equal(usageLines().length, 1);
  fake.restore();
  fake = installFakeFetch([{ match: (u) => u === OPENAI, reply: () => new Response("err", { status: 500 }) }]);
  await assert.rejects(chatJson("rag.pick", SYSTEM, TEXT, 100, 1000), AiError);
  assert.equal(usageLines().length, 1);
});

test("저장: 폴더를 정해 주지 않으면 파일을 만들지 않고 매번 부른다(기본은 꺼짐)", async () => {
  assert.equal(replayEnabled(), false);
  fake = installFakeFetch([chatReply({ a: 1 })]);
  await chatJson("rag.split", SYSTEM, TEXT, 300, 1000);
  await chatJson("rag.split", SYSTEM, TEXT, 300, 1000);
  assert.equal(fake.calls.length, 2);
  assert.deepEqual(files(), []);
});

test("저장: 켜져 있으면 같은 요청의 두 번째 호출은 fetch 없이 저장된 답을 돌려준다", async () => {
  process.env.AI_REPLAY_DIR = dir;
  assert.equal(replayEnabled(), true);
  fake = installFakeFetch([chatReply({ feel: "슬프다" })]);
  const first = await chatJson("rag.split", SYSTEM, TEXT, 300, 1000);
  const second = await chatJson("rag.split", SYSTEM, TEXT, 300, 1000);
  assert.equal(fake.calls.length, 1);
  assert.deepEqual(second, first);
  // 두 번째 기록에는 저장분을 썼다는 표시가 붙는다(실제로는 돈이 나가지 않았다)
  const lines = usageLines();
  assert.equal(lines[0].replay, undefined);
  assert.equal(lines[1].replay, true);
  assert.equal(lines[1].in, 812);
});

test("저장: 파일 이름은 모델과 SHA-256 해시, 파일 안에는 응답만 있고 요청 내용은 없다", async () => {
  process.env.AI_REPLAY_DIR = dir;
  fake = installFakeFetch([chatReply({ feel: "슬프다" })]);
  await chatJson("rag.split", SYSTEM, TEXT, 300, 1000);
  const names = files();
  assert.equal(names.length, 1);
  assert.match(names[0], /^[\w.-]+-[0-9a-f]{64}\.json$/);
  const body = fs.readFileSync(path.join(dir, names[0]), "utf8");
  for (const secret of [SYSTEM, TEXT, "엄마", "test-key"]) assert.ok(!(names[0] + body).includes(secret), secret);
  assert.equal(JSON.parse(body).choices[0].message.content, JSON.stringify({ feel: "슬프다" }));
});

test("저장: 요청이 조금이라도 다르면(문장·지시문·출력 길이) 새로 부른다", async () => {
  process.env.AI_REPLAY_DIR = dir;
  fake = installFakeFetch([chatReply({ a: 1 })]);
  await chatJson("rag.split", SYSTEM, TEXT, 300, 1000);
  await chatJson("rag.split", SYSTEM, `${TEXT}.`, 300, 1000);
  await chatJson("rag.split", `${SYSTEM} `, TEXT, 300, 1000);
  await chatJson("rag.split", SYSTEM, TEXT, 301, 1000);
  assert.equal(fake.calls.length, 4);
  assert.equal(files().length, 4);
});

test("저장: 배포 환경(Vercel)에서는 폴더를 정해 줘도 켜지지 않는다", async () => {
  process.env.AI_REPLAY_DIR = dir;
  process.env.VERCEL = "1";
  assert.equal(replayEnabled(), false);
  fake = installFakeFetch([chatReply({ a: 1 })]);
  await chatJson("rag.split", SYSTEM, TEXT, 300, 1000);
  await chatJson("rag.split", SYSTEM, TEXT, 300, 1000);
  assert.equal(fake.calls.length, 2);
  assert.deepEqual(files(), []);
});

test("저장: 로컬에서 저장해 둔 파일이 있어도 Vercel에서는 읽지 않는다", async () => {
  process.env.AI_REPLAY_DIR = dir;
  fake = installFakeFetch([chatReply({ a: 1 })]);
  await chatJson("rag.split", SYSTEM, TEXT, 300, 1000);
  process.env.VERCEL = "1";
  await chatJson("rag.split", SYSTEM, TEXT, 300, 1000);
  assert.equal(fake.calls.length, 2);
});

test("저장: 형식이 깨진 답과 실패한 호출은 저장하지 않는다(다음에 다시 물어본다)", async () => {
  process.env.AI_REPLAY_DIR = dir;
  fake = installFakeFetch([{ match: (u) => u === OPENAI, reply: () => Response.json({ choices: [{ message: { content: "[1,2]" } }] }) }]);
  await assert.rejects(chatJson("rag.pick", SYSTEM, TEXT, 100, 1000), AiError);
  fake.restore();
  fake = installFakeFetch([{ match: (u) => u === OPENAI, reply: () => new Response("err", { status: 500 }) }]);
  await assert.rejects(chatJson("rag.pick", SYSTEM, TEXT, 100, 1000), AiError);
  assert.deepEqual(files(), []);
});

test("저장: 쓸 수 없는 폴더여도 오류 없이 답을 돌려준다", async () => {
  const blocker = path.join(dir, "파일");
  fs.writeFileSync(blocker, "x");
  process.env.AI_REPLAY_DIR = path.join(blocker, "안쪽"); // 파일 아래에는 폴더를 만들 수 없다
  fake = installFakeFetch([chatReply({ a: 1 })]);
  assert.deepEqual(await chatJson("rag.split", SYSTEM, TEXT, 300, 1000), { a: 1 });
});

test("임베딩(Gateway): 사용량이 남고, 저장이 켜져 있으면 두 번째는 부르지 않는다", async () => {
  process.env.AI_REPLAY_DIR = dir;
  fake = installFakeFetch([{ match: (u) => u === GATEWAY, reply: () => Response.json({ data: [{ embedding: vec512([3, 4]) }], usage: { prompt_tokens: 11, total_tokens: 11 } }) }]);
  const first = await embedTexts([TEXT], 1000);
  const second = await embedTexts([TEXT], 1000);
  assert.equal(fake.calls.length, 1);
  assert.deepEqual(second, first);
  const lines = usageLines();
  assert.equal(lines[0].name, "embed.gateway");
  assert.equal(lines[0].in, 11);
  assert.equal(lines[1].replay, true);
  const names = files();
  assert.equal(names.length, 1);
  assert.ok(!names[0].includes("/") && !fs.readFileSync(path.join(dir, names[0]), "utf8").includes(TEXT));
  // 다른 문장은 새로 부른다
  await embedTexts(["다른 문장"], 1000);
  assert.equal(fake.calls.length, 2);
});
