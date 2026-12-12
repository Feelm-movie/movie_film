// 영화를 K-EXAONE(LG AI연구원)에게 읽히고, feelm의 "아무 생각 없이 쉬고 싶어요" 칩에 얼마나 맞는지 판단을 받아 파일로 모은다.
// 왜: 방향 점수는 장르·영어 키워드 규칙(classify.mjs)으로 만드는데, 규칙은 줄거리를 읽지 못한다.
//     그래서 잔잔하지만 통증·상실을 다뤄 마음이 무거워지는 영화가 "쉬고 싶어요"에 추천됐다(12/9 운영 확인: 〈페인 앤 글로리〉).
//     줄거리를 읽고 판단하는 일은 한국어 언어 모델이 규칙보다 잘한다(12/10 24편 시험).
// 미리 한 번 돌려 파일에 저장하는 작업이다. 서버(배포 환경)는 이 모델을 부르지 않고, 보내는 것은 영화 정보뿐이다(사용자 문장 없음).
// 결과 파일은 사람이 확인하기 전까지 점수에 반영하지 않는다(data/collected는 스크립트가 만든 수집물).
//
// 실행: node --env-file=.env.local scripts/movies/tag-exaone.mjs --titles="안경,극한직업"   (제목으로 몇 편만 시험)
//       node --env-file=.env.local scripts/movies/tag-exaone.mjs --limit=200                (평가 수가 많은 순으로 200편)
//       node --env-file=.env.local scripts/movies/tag-exaone.mjs --all                      (전부. 이미 받은 영화는 건너뛴다)
// 키: EXAONE_API_KEY (.env.local, 내 PC에서만). 호출 한도는 초당 1회·분당 60회·하루 86,400회(12/10 응답 머리말로 확인).
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// ── 지시문 ──
// feelm이 어떤 서비스인지, 쉬기 칩이 화면에서 어떤 말로 보이고 어떤 칩과 같이 놓이는지(content/copy.ts, types/api.ts)를 담는다.
// 칩 하나만 묻는다: 열 가지를 한 번에 물었더니 판단은 좋았지만 추론이 길어져 한 편에 약 95초가 걸렸고 40편 중 25편이 시간 초과됐다(12/10).
// 다른 칩을 강화할 때는 같은 틀로 칩마다 지시문을 따로 만든다.
//
// 쉬기의 뜻 (12/10 태오): "쉬고 싶다는 힐링에 맞는 테마의 영화가 나와야 한다." 조용한지가 아니라 테마를 본다.
//   태오가 직접 든 예: 카모메 식당, 리틀 포레스트, 어바웃 타임, 꾸뻬씨의 행복여행, 미드나잇 인 파리, 아메리칸 셰프.
//   12/9의 "잔잔한 영화여야 해"는 이 뜻의 일부였다. "조용하고 자극 없는 영화"로만 좁혀 읽으면 위 여섯 편 중 넷이 떨어진다(12/10 시험).
//   여섯 편의 공통점("지친 사람이 멈추고 삶을 다시 좋아하게 되는 이야기")은 Claude가 읽어 낸 해석이다. 태오가 한 말은 위 따옴표와 영화 제목까지다.
// 갈래 가운데 "포근한 사랑", "음악", "따뜻한 동화"는 12/10에 로튼토마토의 feel-good 목록(170편)과 키노라이츠의 힐링 컬렉션 이름을 보고 더했다.
// 그 목록에는 시끄러운 코미디와 액션도 섞여 있어(웃기 칩 쪽) 목록을 그대로 따르지 않고 갈래만 참고했다.
export const REST_KINDS = ["음식", "여행", "일상", "삶의 소중함", "다정한 사람들", "자연", "포근한 사랑", "음악", "따뜻한 동화"];

export const SYSTEM = `너는 영화 추천 서비스 feelm의 영화 분류 담당이다.

[서비스]
feelm은 사용자가 지금 마음을 한 문장으로 쓰면, 그 마음에 맞는 영화를 딱 1편 골라 준다.
사용자는 문장을 쓴 뒤 "지금은 어떤 영화가 필요하세요?"라는 물음에 칩(버튼) 하나를 고른다. 칩이 곧 사용자의 바람이다.
고른 칩과 내용이 맞지 않는 영화가 추천되면 사용자는 "이 서비스는 내 말을 안 듣는구나" 하고 떠난다.
그래서 영화마다 "이 칩을 고른 사람에게 이 영화를 내밀어도 되는가"를 미리 판단해 둔다. 네가 할 일이 그 판단이다.

[이번에 판단할 칩] "아무 생각 없이 쉬고 싶어요"
이 칩을 고르는 사람: 일에 치이거나 싫은 소리를 듣고 몹시 지친 사람, 뭘 해도 재미없이 축 처진 사람.
이 사람이 바라는 것은 "힐링"이다. 영화를 보는 동안 숨을 돌리고, 보고 나면 마음이 풀려서 "내 삶도 괜찮네" 싶어지는 것.
이 칩은 화면에서 "힘을 얻고 싶어요", "웃고 싶어요", "다른 데 푹 빠지고 싶어요"와 나란히 놓인다. 사용자는 그 셋이 아니라 이 칩을 골랐다.
 - 힘을 얻는 영화(도전하고 이겨 내는 이야기)와 다르다. 힐링은 애써 이기는 것이 아니라 내려놓고 회복하는 것이다.
 - 웃기는 영화와 다르다. 웃음이 있어도 되지만, 웃기는 것이 목적인 영화가 아니다.
 - 빠져드는 영화(긴장·추격·반전)와 다르다.

[힐링 영화란] 서비스를 만든 사람이 든 본보기 여섯 편이다. 이 여섯 편에 공통된 것을 기준으로 삼는다.
- 카모메 식당: 낯선 나라에서 작은 식당을 열고, 음식과 함께 사람들이 천천히 모여든다.
- 리틀 포레스트: 도시 생활에 지쳐 고향으로 돌아와, 제철 음식을 해 먹으며 사계절을 보낸다.
- 아메리칸 셰프: 혹평을 받고 일자리를 잃은 요리사가 푸드트럭을 몰고 아들과 여행하며 요리의 기쁨을 되찾는다.
- 꾸뻬씨의 행복여행: 매일이 똑같아 지친 의사가 행복이 무엇인지 찾아 여행을 떠난다.
- 미드나잇 인 파리: 지금 삶이 불만스러운 작가가 파리의 밤거리를 걷다 동경하던 시절로 들어간다.
- 어바웃 타임: 시간을 되돌릴 수 있는 청년이 결국 평범한 하루하루의 소중함을 알게 된다.
공통점: 지치거나 막힌 사람이 잠시 멈추고, 음식·여행·풍경·사람 같은 작은 것에서 삶을 다시 좋아하게 된다.
보는 사람은 주인공을 따라 같이 숨을 돌린다. 세상이 다정하고 보기 좋게 그려지며, 보고 나면 따뜻하다.

[판단 기준]
1. 조용한지가 아니라 테마를 본다. 활기차고 웃음이 있어도(아메리칸 셰프), 환상적인 설정이 있어도(미드나잇 인 파리, 어바웃 타임) 힐링일 수 있다.
2. 슬픈 장면이 있어도 된다. 어바웃 타임에는 아버지와의 이별이 나오지만 영화가 남기는 것은 삶에 대한 애정이다. 보고 난 뒤의 기분이 따뜻한지를 본다.
3. 반대로 조용하다고 힐링은 아니다. 쓸쓸함·외로움·후회를 곱씹는 영화, 느리고 건조한 예술 영화는 잔잔해도 힐링이 아니다.
4. 지친 사람에게 지치는 일을 다시 보여 주면 안 된다. 일터의 압박, 계속 꼬이는 소동, 다투는 관계가 줄곧 이어지는 영화는 가볍고 웃겨도 힐링이 아니다.
   (예: 결혼식 준비가 끝없이 꼬이는 소동극 → 아니다. 일을 그만두고 좋아하는 요리를 다시 하는 이야기 → 맞다)
5. 영화가 훌륭한지, 유명한지는 점수와 상관없다.
6. 주어진 정보만 근거로 삼는다. 내용을 모르는 영화는 아는 척하지 않는다.
7. 줄거리는 사건과 갈등 위주로 적혀 있어 실제 영화보다 무겁게 읽힌다. "분위기 키워드"와 "관객 리뷰 발췌"가 있으면 그것이 보고 난 기분의 더 믿을 만한 근거다.
   관객이 feel-good, heartwarming, comforting, charming처럼 말하면 줄거리에 갈등이 있어도 따뜻한 영화다. depressing, tense, bleak, heartbreaking처럼 말하면 줄거리가 순해 보여도 아니다.

[힐링의 범주] 힐링 영화는 대개 아래 아홉 가지 중 하나다. 가장 가까운 것 하나를 고른다.
- 음식: 요리하고 차리고 먹는 일이 중심이다. 작은 식당, 집밥, 요리로 되찾는 기쁨.
- 여행: 익숙한 곳을 떠나 낯선 곳에서 숨을 돌린다. 느린 여행, 낭만적인 도시, 길 위의 만남.
- 일상: 큰 사건 없이 누군가의 하루하루를 따라간다. 반복되는 일, 산책, 동네.
- 삶의 소중함: 평범한 하루, 가족, 지금 가진 것이 얼마나 좋은지 알게 된다.
- 다정한 사람들: 이웃·가족·친구·세대가 다른 사람들이 서로 조금씩 돕는다. 갈등이 작고 따뜻하게 풀린다.
- 자연: 시골·바다·숲·계절·동물이 중심이다. 자연과 동물을 보여 주는 다큐멘터리도 여기 든다.
- 포근한 사랑: 다정하고 예쁜 사랑 이야기. 오해와 다툼이 가볍고, 보고 나면 기분이 좋아진다. 집착·배신·이별의 아픔이 중심이면 아니다.
- 음악: 노래하고 연주하며 마음이 풀리는 이야기. 경쟁과 성공이 중심이면 아니다.
- 따뜻한 동화: 순하고 다정한 세계를 그린 애니메이션·가족 영화. 악당과 싸우는 모험이 중심이면 아니다.

[힐링이 아닌 것] 0 또는 1을 준다.
- 죽음·병·상실·학대·가난을 보는 내내 다뤄, 보고 나면 먹먹하거나 무거운 영화.
- 액션·스릴러·범죄·공포·전쟁. 긴장하게 만드는 영화.
- 불안·분노·냉소가 깔린 영화. 풍자, 사회 고발.
- 줄곧 소란스럽고 꼬이기만 하는 소동극, 일이나 관계의 스트레스를 그대로 보여 주는 영화.
- 설정이나 단서를 따라가는 것이 재미의 중심인 SF·미스터리.
- 쓸쓸함과 후회를 곱씹는 영화, 느리고 건조해 보는 사람이 애써야 하는 영화.
- 도전하고 훈련해서 이겨 내는 이야기는 "힘을 얻고 싶어요" 쪽이다. 2를 넘지 않는다.

[점수] rest는 0~3의 정수.
0 = 쉬고 싶은 사람에게 내밀면 안 된다.
1 = 따뜻하거나 편안한 면이 조금 있지만 힐링 영화라고 하기엔 약하다.
2 = 힐링 영화다. 추천해도 된다.
3 = 처음부터 끝까지 힐링이 이야기의 중심이다. 먼저 내밀 영화다. 본보기 여섯 편만 3이 아니다. 같은 내용의 영화면 처음 보는 영화에도 3을 준다.

[출력] JSON 하나만. 다른 글을 붙이지 않는다. 길게 따지지 말고 줄거리를 읽은 대로 바로 판단한다.
{"rest": 0~3, "rest_kind": rest가 2 이상이면 범주 하나("음식","여행","일상","삶의 소중함","다정한 사람들","자연","포근한 사랑","음악","따뜻한 동화"), 0~1이면 "없음",
 "warm": 보고 나면 따뜻한가(true/false), "heavy": 보고 나면 마음이 무거워지는가(true/false), "loud": 줄곧 시끄럽거나 정신없는가(true/false),
 "why": "그렇게 판단한 까닭을 한국어 한 문장으로"}`;

/** 영화 한 편을 지시문에 붙일 글로. 줄거리는 길면 자른다(토큰과 시간을 아낀다) */
export function movieText(m) {
  return [
    `제목: ${m.title}${m.year ? ` (${m.year})` : ""}`,
    `장르: ${m.genres.join(", ")}`,
    m.runtime ? `상영 시간: ${m.runtime}분` : "",
    moodsOf(m).length ? `분위기 키워드(관객이 느낀 것): ${moodsOf(m).join(", ")}` : "",
    (m.keywords ?? []).length ? `키워드: ${m.keywords.filter((k) => !MOOD_WORDS.test(k)).slice(0, 20).join(", ")}` : "",
    m.tagline ? `한 줄: ${m.tagline}` : "",
    `줄거리: ${(m.overview ?? "").slice(0, 600)}`,
    (m.reviews ?? []).length ? `관객 리뷰 발췌:\n${m.reviews.map((r) => `- ${r}`).join("\n")}` : "",
  ].filter(Boolean).join("\n");
}

// TMDB 키워드 가운데 줄거리 소재가 아니라 "보고 난 기분"을 적은 것. 15개에서 자르면 뒤에 붙은 이 말들이 빠져서 따로 앞에 둔다.
const MOOD_WORDS = /^(comforting|lighthearted|light-hearted|cheerful|hopeful|whimsical|joyful|calm|amused|admiring|appreciative|nostalgic|inspirational|playful|romantic|feel-good|heartwarming|uplifting|relaxed|tender|bittersweet|depressing|sad|melancholy|tense|anxious|disturbing|suspenseful|angry|cynical|bleak|tragic|dramatic|intense|frantic|absurd|sentimental|thoughtful|empathetic|sincere|gentle|cautionary|aggressive|grim|somber|compassionate|optimistic|enchant|awestruck|excited|exhilarated)$/i;
const moodsOf = (m) => (m.keywords ?? []).filter((k) => MOOD_WORDS.test(k));

/** TMDB 리뷰에서 앞부분만 조금씩 가져온다(영어뿐이고, 없는 영화가 많다). 줄거리에 없는 "보고 난 기분"의 근거로 쓴다 */
export async function fetchReviews(id, key) {
  const bearer = key.length > 60;
  const r = await fetch(`https://api.themoviedb.org/3/movie/${id}/reviews?language=en-US${bearer ? "" : `&api_key=${key}`}`, bearer ? { headers: { authorization: `Bearer ${key}` } } : {});
  if (!r.ok) return [];
  const j = await r.json();
  return (j.results ?? []).slice(0, 4).map((x) => String(x.content ?? "").replace(/\s+/g, " ").slice(0, 350));
}

/** 모델의 답이 약속한 모양인지 확인해 깨끗한 값만 돌려준다. 모양이 틀리면 null(그 영화는 다시 받는다) */
export function parseTag(content) {
  let j;
  try {
    j = JSON.parse(String(content ?? "").trim()); // 답 앞에 줄바꿈이 붙어 올 수 있다(문서)
  } catch {
    return null;
  }
  if (!Number.isInteger(j?.rest) || j.rest < 0 || j.rest > 3) return null;
  if (![j.warm, j.heavy, j.loud].every((x) => typeof x === "boolean")) return null;
  // 점수와 범주가 서로 어긋나면(2점 이상인데 범주가 없거나, 0~1점인데 범주가 있음) 판단이 흔들린 것이라 다시 받는다
  const kind = REST_KINDS.includes(j.rest_kind) ? j.rest_kind : null;
  if (j.rest >= 2 ? !kind : j.rest_kind !== "없음") return null;
  return { rest: j.rest, restKind: kind, warm: j.warm, heavy: j.heavy, loud: j.loud, why: typeof j.why === "string" ? j.why.slice(0, 200) : "" };
}

const URL_CHAT = "https://api.exaone.ai/v1/chat/completions";
const MODEL = "k-exaone";
// 추론을 끌 수 없는 모델이다. low로도 추론이 길어져 답이 잘리는 일이 있어(12/10: 3,000토큰에서 40편 중 4편) 넉넉히 준다
const MAX_TOKENS = 6000;
const TIMEOUT_MS = 180_000;
const GAP_MS = 1100; // 초당 1회 한도
const IN_FLIGHT = 8; // 응답이 3~45초로 들쭉날쭉해, 1.1초마다 하나씩 보내되 동시에 기다리는 수를 막는다

async function tagOne(m, key) {
  const started = Date.now();
  const res = await fetch(URL_CHAT, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      reasoning_effort: "low",
      response_format: { type: "json_object" },
      messages: [{ role: "system", content: SYSTEM }, { role: "user", content: movieText(m) }],
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) return { error: `http ${res.status}`, retryAfter: Number(res.headers.get("retry-after")) || 0, ms: Date.now() - started };
  const j = await res.json();
  const tag = parseTag(j.choices?.[0]?.message?.content);
  const usage = { in: j.usage?.prompt_tokens, out: j.usage?.completion_tokens, reasoning: j.usage?.completion_tokens_details?.reasoning_tokens };
  if (!tag) return { error: `모양 틀림(${j.choices?.[0]?.finish_reason})`, ms: Date.now() - started, ...usage };
  return { ...tag, ms: Date.now() - started, ...usage };
}

async function main() {
  const key = process.env.EXAONE_API_KEY;
  if (!key) throw new Error("EXAONE_API_KEY가 없습니다(.env.local)");
  const arg = (name) => (process.argv.find((a) => a.startsWith(`--${name}=`)) ?? "").slice(name.length + 3);
  const OUT = arg("out") || "data/collected/exaone-tags.jsonl";
  const all = JSON.parse(readFileSync("data/collected/movies.json", "utf8")).movies;
  const byVotes = [...all].sort((a, b) => (b.voteCount ?? 0) - (a.voteCount ?? 0));

  let targets;
  let withReviews = "";
  const inFlight = Number(arg("flight")) || IN_FLIGHT;
  if (arg("titles")) targets = arg("titles").split(arg("titles").includes("|") ? "|" : ",").map((t) => byVotes.find((m) => m.title === t.trim())).filter(Boolean);
  else if (arg("ids")) { const ids = new Set(JSON.parse(readFileSync(arg("ids"), "utf8"))); targets = byVotes.filter((m) => ids.has(m.id)); } // 후보 번호 목록 파일
  else if (arg("limit")) targets = byVotes.slice(0, Number(arg("limit")));
  else if (process.argv.includes("--all")) targets = byVotes;
  else throw new Error("--titles=, --limit=, --all 중 하나를 주세요");

  // 이미 받은 영화는 건너뛴다(중간에 끊겨도 이어서 받는다). 한 줄에 영화 한 편
  const done = new Set(existsSync(OUT) ? readFileSync(OUT, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).id) : []);
  targets = targets.filter((m) => !done.has(m.id) && (m.overview ?? "").length >= 20);
  if (process.argv.includes("--reviews")) {
    const tk = process.env.TMDB_API_KEY;
    if (!tk) throw new Error("TMDB_API_KEY가 없습니다(.env.local)");
    withReviews = tk; // 영화마다 보내기 직전에 가져온다(수천 편을 미리 다 받으면 시작이 늦다)
  }
  console.log(`받을 영화 ${targets.length}편 (이미 받은 ${done.size}편은 건너뜀) → ${OUT}`);

  let ok = 0, failed = 0, flying = 0;
  const times = [];
  const jobs = [];
  for (const m of targets) {
    while (flying >= inFlight) await new Promise((r) => setTimeout(r, 200));
    flying++;
    jobs.push(
      (withReviews ? fetchReviews(m.id, withReviews).catch(() => []).then((rv) => { m.reviews = rv; }) : Promise.resolve())
        .then(() => tagOne(m, key))
        .catch((e) => ({ error: String(e?.name === "TimeoutError" ? "timeout" : e?.message ?? e) }))
        .then((r) => {
          flying--;
          if (r.error) {
            failed++;
            console.log(`✗ ${m.title}: ${r.error}`);
            return;
          }
          ok++;
          times.push(r.ms);
          appendFileSync(OUT, `${JSON.stringify({ id: m.id, title: m.title, ...r })}\n`);
          if (targets.length <= 60) console.log(`✓ ${m.title} 쉬기 ${r.rest} ${r.restKind ?? "없음"} | 따뜻 ${r.warm} 무거움 ${r.heavy} 시끄러움 ${r.loud} | ${Math.round(r.ms / 1000)}초 | ${r.why}`);
          else if (ok % 50 === 0) console.log(`${ok}편 받음, 실패 ${failed}편`);
        }),
    );
    await new Promise((r) => setTimeout(r, GAP_MS));
  }
  await Promise.all(jobs);
  times.sort((a, b) => a - b);
  console.log(`\n받음 ${ok}편, 실패 ${failed}편(다시 돌리면 실패한 영화만 받는다)`);
  if (times.length) console.log(`응답 시간: 가운데값 ${times[Math.floor(times.length / 2)]}ms, 가장 느림 ${times.at(-1)}ms`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
