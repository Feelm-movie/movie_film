// 영화마다 감정 추천에 쓸 칸을 규칙으로 붙인다 (LLM을 부르지 않아 비용이 없다).
// 근거: TMDB 장르(한국어)·TMDB 키워드(영어)·한글 줄거리·태그라인. 예전 EXAONE 메모(data/curated/movie-themes.exaone.json)가 있는 영화는 피할 소재에 합친다.
//
// 칸
//   weight     무게: "가벼움" | "중간" | "깊음"
//   moods      분위기 1~2개: 따뜻함·유쾌함·설렘·잔잔함·먹먹함·긴장감·오싹함·통쾌함·몽환·씁쓸함
//   directions 어울리는 방향 1~3개: types/api.ts의 DIRECTIONS와 같은 ID (cry·comfort·shift·stay·rest·energy·laugh·thrill·vent·think)
//   avoid      피할 소재 0개 이상: 예전 엔진(care.ts)과 같은 10개 이름
//
// 사용: node scripts/movies/classify.mjs   (data/collected/movies.json → data/collected/tags.json, 분포와 EXAONE 대비 일치율을 출력)

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const THEMES = [
  "반려동물의 죽음",
  "가까운 사람의 죽음",
  "가족의 투병과 죽음",
  "자살과 자해",
  "따돌림과 괴롭힘",
  "폭력과 학대",
  "아이를 잃는 일",
  "성폭력",
  "전쟁과 학살",
  "잔인한 묘사",
];
export const MOODS = ["따뜻함", "유쾌함", "설렘", "잔잔함", "먹먹함", "긴장감", "오싹함", "통쾌함", "몽환", "씁쓸함"];
export const DIRECTIONS = ["cry", "comfort", "shift", "stay", "rest", "energy", "laugh", "thrill", "vent", "think"];

// ── 피할 소재: [이름, TMDB 키워드 정규식, 한글 줄거리 정규식] ──
const KIN = "엄마|어머니|아버지|아빠|아내|남편|부모|할머니|할아버지|형|누나|언니|오빠|동생|친구|연인|약혼자|약혼녀|애인|여자친구|남자친구";
const AVOID_RULES = [
  ["반려동물의 죽음", /death of (a |his |her )?(pet|dog|cat)|dying (dog|cat|pet)|pet (death|loss)|dog dies|loss of (a )?pet/, /(반려견|반려묘|반려동물|강아지|애견).{0,15}(죽|떠나|잃|무지개)/],
  [
    "가까운 사람의 죽음",
    /grief|grieving|mourning|bereavement|death of (a |his |her |their )?(mother|father|wife|husband|son|daughter|brother|sister|friend|best friend|parent|parents|loved one|girlfriend|boyfriend|spouse|fiancee?|grandmother|grandfather)|loss of (a )?(loved one|mother|father|wife|husband|spouse|friend)|widow(er)?\b|dealing with death|funeral/,
    new RegExp(`(${KIN}).{0,12}(죽음|세상을 떠|잃|사망|장례)|사별|장례식|애도|유품`),
  ],
  [
    "가족의 투병과 죽음",
    /cancer|terminal illness|terminally ill|dementia|alzheimer|leukemia|hospice|chemotherapy|cystic fibrosis|\bals\b|amyotrophic|dying (mother|father|wife|husband)|brain tumor|disease/,
    /시한부|말기|불치병|암 (진단|선고|투병)|투병|백혈병|치매|낭포성 섬유증|루게릭|호스피스/,
  ],
  ["자살과 자해", /suicide|self[- ]harm|euthanasia|self-destruction/, /자살|자해|안락사|극단적 선택|스스로 목숨/],
  ["따돌림과 괴롭힘", /bully|bullying|cyberbullying|school violence|ostracism/, /왕따|따돌림|학교 ?폭력|학폭|괴롭힘/],
  [
    "폭력과 학대",
    /child abuse|domestic (violence|abuse)|abusive (father|mother|parent|husband|relationship|stepfather)|physical abuse|emotional abuse|psychological abuse|torture|violence against women|child neglect/,
    /학대|가정 ?폭력|고문|(아동|여성).{0,4}폭력/,
  ],
  [
    "아이를 잃는 일",
    /death of (a |their |his |her )?(child|son|daughter|baby|children)|missing child|loss of (a )?child|dead child|grieving (parent|mother|father)|stillbirth|miscarriage|kidnapped child|child kidnapping/,
    /(아이|아들|딸|자식|아기|어린 동생).{0,8}(잃|죽음|사망|실종|숨지)|유괴/,
  ],
  ["성폭력", /\brape\b|raped|sexual (abuse|assault|violence|harassment)|incest|molestation|pedophil|child sexual abuse/, /성폭행|강간|성폭력|성추행|성적 학대|겁탈|성범죄/],
  [
    "전쟁과 학살",
    /holocaust|genocide|massacre|concentration camp|world war (i|ii|one|two)|vietnam war|korean war|war crimes?|ethnic cleansing|nazi|battlefield|war veteran/,
    /학살|홀로코스트|수용소|(세계|한국|베트남|태평양|이라크|아프간|6\.25|육이오) ?전쟁|전쟁터|참전|전장/,
  ],
  [
    "잔인한 묘사",
    /\bgore\b|gory|splatter|body horror|slasher|cannibal|dismember|extreme violence|graphic violence|decapitat|torture porn|brutal(ity)?|mutilation|serial killer/,
    /토막|난도질|식인|잔혹하게|살육/,
  ],
];

// ── 분위기 점수: 장르 점수 + 키워드 점수 ──
const MOOD_GENRE = {
  따뜻함: { 가족: 2, 애니메이션: 1, 음악: 0.5 },
  유쾌함: { 코미디: 3, 애니메이션: 0.5 },
  설렘: { 로맨스: 2.5 },
  잔잔함: { 드라마: 1, 다큐멘터리: 1, 음악: 0.5 },
  먹먹함: { 드라마: 0.5, 전쟁: 0.5 },
  긴장감: { 스릴러: 2.5, 미스터리: 1.5, 범죄: 1 },
  오싹함: { 공포: 3 },
  통쾌함: { 액션: 2, 서부: 1, 모험: 0.5 },
  몽환: { 판타지: 1.5, SF: 1, 애니메이션: 0.5 },
  씁쓸함: { 범죄: 0.5 },
};
const MOOD_KW = {
  따뜻함: /heartwarming|feel-good|friendship|family relationships|kindness|healing|found family|coming of age|small town|father son relationship|mother daughter relationship|grandparent|neighbor|community|christmas|animal|dog|cat/,
  유쾌함: /parody|spoof|slapstick|satire|buddy|absurd|comedy|farce|mockumentary|hilarious|prank|road trip/,
  설렘: /romantic comedy|first love|falling in love|love at first sight|romance|love triangle|summer love|teen romance|wedding|dating|crush/,
  잔잔함: /slice of life|everyday life|quiet|countryside|food|cooking|meditative|nature|daily life|rural|tea|seasons|village|introspective|minimalism/,
  먹먹함: /tragedy|tearjerker|grief|loss|melancholy|sad ending|tragic|heartbreak|dying|terminal illness|sacrifice|regret/,
  긴장감: /suspense|heist|conspiracy|chase|survival|hostage|cat and mouse|psychological thriller|investigation|detective|manhunt|kidnapping|whodunit|espionage|spy/,
  오싹함: /supernatural|ghost|haunted|zombie|demon|possession|creature|monster|exorcism|occult|witch|vampire|curse|evil spirit/,
  통쾌함: /revenge|vigilante|martial arts|underdog|sports|superhero|one man army|shootout|kung fu|fight|car chase|explosion|boxing/,
  몽환: /surreal|dream|time travel|magic|fairy tale|parallel world|mind-bending|surrealism|alternate reality|afterlife|fantasy world|space|dystopia|virtual reality/,
  씁쓸함: /dark comedy|black comedy|satire|loneliness|alienation|midlife crisis|social commentary|divorce|class differences|regret|existentialism|unrequited love|corruption|poverty|disillusionment|nihilism|class struggle/,
};

// ── 무게 점수 ──
const WEIGHT_GENRE = { 전쟁: 2, 역사: 1, 드라마: 1, 범죄: 1, 공포: 0.5, 스릴러: 0.5, 미스터리: 0.5, 다큐멘터리: 0.5, 코미디: -1.5, 가족: -1.5, 애니메이션: -1, 음악: -0.5, 로맨스: -0.5, 모험: -0.5, 판타지: -0.5, 액션: -0.5 };
const HEAVY_KW = /tragedy|tragic|grief|depression|holocaust|existential|melancholy|addiction|mental illness|poverty|injustice|trauma|terminal illness|death penalty|based on true story|biography|social realism/;
const LIGHT_KW = /feel-good|heartwarming|slapstick|parody|spoof|buddy comedy|light-hearted|whimsical|lighthearted|musical|family friendly|talking animal|cartoon/;
const HEAVY_THEME = { "자살과 자해": 1, 성폭력: 1.5, "아이를 잃는 일": 1, "전쟁과 학살": 1, "가족의 투병과 죽음": 1, "가까운 사람의 죽음": 0.5, "폭력과 학대": 0.5, "잔인한 묘사": 0.5 };


const has = (m, g) => m.genres.includes(g);

export function classify(m, exaoneThemes = []) {
  const kw = (m.keywords ?? []).join(" | ").toLowerCase();
  const text = `${m.tagline ?? ""} ${m.overview ?? ""}`;

  // 피할 소재
  const ruled = AVOID_RULES.filter(([, k, o]) => k.test(kw) || o.test(text)).map(([t]) => t);
  if (has(m, "전쟁") && !ruled.includes("전쟁과 학살")) ruled.push("전쟁과 학살");
  if (has(m, "공포") && /serial killer|slasher|zombie|cannibal|torture/.test(kw) && !ruled.includes("잔인한 묘사")) ruled.push("잔인한 묘사");
  const avoid = THEMES.filter((t) => ruled.includes(t) || exaoneThemes.includes(t));

  // 무게
  let w = 0;
  for (const g of m.genres) w += WEIGHT_GENRE[g] ?? 0;
  if (HEAVY_KW.test(kw)) w += 1;
  if (LIGHT_KW.test(kw)) w -= 1;
  for (const t of avoid) w += HEAVY_THEME[t] ?? 0;
  const weight = w <= -1 ? "가벼움" : w >= 2 ? "깊음" : "중간";

  // 분위기
  const s = Object.fromEntries(MOODS.map((x) => [x, 0]));
  for (const x of MOODS) {
    for (const g of m.genres) s[x] += MOOD_GENRE[x][g] ?? 0;
    if (MOOD_KW[x].test(kw)) s[x] += 1.5;
  }
  for (const t of ["가까운 사람의 죽음", "가족의 투병과 죽음", "아이를 잃는 일", "반려동물의 죽음"]) if (avoid.includes(t)) s.먹먹함 += 1.5;
  if (weight === "깊음") (s.먹먹함 += 0.5), (s.씁쓸함 += 0.5), (s.유쾌함 -= 1), (s.설렘 -= 0.5), (s.따뜻함 -= 0.5);
  if (weight === "가벼움") (s.먹먹함 -= 1), (s.씁쓸함 -= 0.5);
  if (has(m, "드라마") && has(m, "로맨스")) s.먹먹함 += 0.5;
  if (has(m, "드라마") && !["스릴러", "공포", "액션", "범죄", "전쟁"].some((g) => has(m, g)) && weight !== "깊음") s.잔잔함 += 0.5;
  if (avoid.includes("잔인한 묘사") || avoid.includes("성폭력")) (s.따뜻함 -= 2), (s.잔잔함 -= 1);
  const ranked = MOODS.map((x) => [x, s[x]]).sort((a, b) => b[1] - a[1]);
  const moods = [ranked[0][1] > 0 ? ranked[0][0] : has(m, "드라마") ? "잔잔함" : "긴장감"];
  if (ranked[1][1] >= 2 && ranked[1][1] >= ranked[0][1] * 0.6) moods.push(ranked[1][0]);

  // 어울리는 방향: 규칙표 점수 (4점 이상이면 1). 기준 문장 유사도와 섞는 일은 embed.mjs가 한다
  const heavy = w >= 2;
  const anyG = (...gs) => gs.some((g) => has(m, g));
  const deathTheme = ["가까운 사람의 죽음", "가족의 투병과 죽음", "아이를 잃는 일", "반려동물의 죽음"].some((t) => avoid.includes(t));
  const raw = {};
  for (const [dir, rule] of Object.entries(DIR_RULES)) {
    let v = 0;
    for (const g of m.genres) v += rule.genres[g] ?? 0;
    if (rule.kw.test(kw)) v += rule.kwPts;
    raw[dir] = v;
  }
  if (deathTheme) raw.cry += 1;
  if (anyG("공포")) (raw.cry -= 3), (raw.laugh -= has(m, "코미디") ? 0 : 1), (raw.think -= 1), (raw.stay -= 2);
  if (anyG("코미디")) raw.cry -= 1;
  if (anyG("공포", "스릴러", "범죄", "전쟁")) (raw.comfort -= 2), (raw.rest -= 2);
  if (avoid.includes("잔인한 묘사") || avoid.includes("성폭력")) raw.comfort -= 3;
  if (anyG("액션")) raw.stay -= 2;
  if (heavy) (raw.shift -= 1.5), (raw.think += 1), (raw.energy -= 1);
  if ((m.runtime ?? 100) > 140) raw.rest -= 1;
  // 쉬기는 "잔잔한 영화"다 (12/9 태오 결정). 전에는 코미디에 가장 큰 점수(1.5)를 줘서 쉬기와 웃기 점수가 같이 움직였고(상관 0.73),
  // "아무 생각 없이 쉬고 싶어요"를 고른 사람에게 웃기 점수가 더 높은 소동극이 추천됐다.
  // 잔잔함은 분위기 점수(위 MOODS)를 그대로 쓴다. 시끄럽거나(액션·소동극) 무겁거나(깊은 무게·죽음 소재·먹먹함) 하면 쉬는 영화가 아니다.
  if (moods.includes("잔잔함")) raw.rest += 1;
  if (moods.includes("먹먹함") || moods.includes("씁쓸함")) raw.rest -= 1.5;
  if (anyG("액션")) raw.rest -= 2;
  if (heavy) raw.rest -= 2;
  if (deathTheme) raw.rest -= 2;
  if (/parody|spoof|slapstick|farce|absurd|buddy comedy/.test(kw)) raw.rest -= 1;
  const rule = Object.fromEntries(DIRECTIONS.map((x) => [x, Math.round(Math.min(1, Math.max(0, raw[x] / 4)) * 100) / 100]));

  return {
    weight: Math.round(Math.min(1, Math.max(0, (w + 2) / 6)) * 100) / 100, // 0 가벼움 ~ 1 무거움
    weightLabel: weight,
    moods,
    rule,
    avoid,
    ...(ruled.length < avoid.length ? { avoidFrom: "규칙+EXAONE" } : {}),
  };
}

// 방향 규칙표 (docs와 사용자에게 보여 준 초안과 같다)
const DIR_RULES = {
  cry: { genres: { 드라마: 1, 로맨스: 0.5 }, kw: /grief|tearjerker|tragedy|tragic|terminal illness|death of|sacrifice|loss of/, kwPts: 2 },
  // 애니메이션은 분위기가 아니라 만드는 방식이라 방향 점수에 넣지 않는다. 넣었더니 '쉬고 싶어요' 위쪽 400편의 98%,
  // '위로'의 83%가 애니메이션이 됐다(12/2 태오: "실사보다 애니메이션이 엄청 많다"). 가족도 아이용 영화로 쏠려 낮췄다.
  comfort: { genres: { 가족: 1, 드라마: 0.5 }, kw: /heartwarming|friendship|feel-good|kindness|healing|found family|small town|neighbor/, kwPts: 2 },
  shift: { genres: { 모험: 2, 판타지: 1.5, 코미디: 1, SF: 1, 액션: 0.5 }, kw: /road trip|journey|magic|adventure|travel/, kwPts: 1.5 },
  stay: { genres: { 드라마: 1, 로맨스: 1 }, kw: /slice of life|loneliness|everyday life|melancholy|nostalgia|first love|coming of age/, kwPts: 2 },
  // 쉬기 = 잔잔한 영화(12/9 태오). 코미디 점수를 뺐다(웃기와 구분). 조용한 일상·음식·자연 같은 낱말에 점수를 준다
  rest: { genres: { 드라마: 1, 가족: 0.5, 로맨스: 0.5, 다큐멘터리: 0.5, 음악: 0.5 }, kw: /(^|\| )(slice of life|everyday life|daily life|routine|quiet|countryside|rural area|rural|village|seaside town|small town|seasons|cooking|gastronomy|japanese cuisine|relaxation|meditative|healing|feel-good|light-hearted|lighthearted)( \||$)/, kwPts: 2.5 },
  energy: { genres: { 음악: 1, 액션: 0.5 }, kw: /underdog|sports|inspirational|overcoming|perseverance|competition|training|coach|dance|olympics|teamwork/, kwPts: 2.5 },
  laugh: { genres: { 코미디: 3 }, kw: /parody|spoof|slapstick|satire|buddy comedy|farce|absurd/, kwPts: 1.5 },
  vent: { genres: { 액션: 2, 서부: 1, 범죄: 0.5 }, kw: /revenge|vigilante|martial arts|one man army|justice|superhero|shootout|kung fu/, kwPts: 2 },
  thrill: { genres: { 스릴러: 2.5, 공포: 1.5, 미스터리: 1.5, 액션: 1, SF: 1, 모험: 0.5 }, kw: /suspense|heist|chase|survival|conspiracy|twist ending|cat and mouse|psychological thriller/, kwPts: 1.5 },
  think: { genres: { 다큐멘터리: 1.5, 드라마: 0.5, SF: 0.5, 역사: 0.5, 전쟁: 0.5 }, kw: /philosophy|existential|mind-bending|identity|memory|social commentary|moral dilemma|human nature|nonlinear/, kwPts: 2 },
};

// 방향마다 기준 문장 3개. 영화 벡터와 같은 모델·차원으로 한 번 임베딩해 영화와 비교한다
export const ANCHORS = {
  cry: ["슬프고 애틋한 이야기에 눈물이 나는 영화", "사랑하는 사람을 떠나보내는 아픔을 그린 감동 드라마", "보고 나면 실컷 울고 마음이 후련해지는 영화"],
  comfort: ["다정한 사람들이 서로를 보듬는 따뜻한 영화", "지친 마음을 다독여 주는 힐링 영화", "작은 친절과 우정이 마음을 데워 주는 이야기"],
  shift: ["현실을 잊고 새로운 세계로 떠나는 신나는 모험", "기분 전환이 되는 밝고 경쾌한 영화", "색다른 볼거리로 머리를 환기해 주는 영화"],
  stay: ["쓸쓸하고 복잡한 마음에 조용히 공감해 주는 영화", "외로움과 일상의 감정을 섬세하게 그린 잔잔한 이야기", "설레는 마음을 그대로 이어 가게 하는 로맨스"],
  rest: ["잔잔하고 평화로운 일상을 담은 조용한 영화", "큰 사건 없이 느긋하게 흘러가는 편안하고 소소한 영화", "맛있는 음식과 느긋한 일상이 나오는 편안한 영화"],
  energy: ["포기하지 않고 꿈을 향해 도전하는 약자의 성장 이야기", "스포츠와 훈련으로 한계를 넘어서는 감동 실화", "다시 해 볼 힘과 용기를 주는 영화"],
  laugh: ["처음부터 끝까지 빵빵 터지는 코미디", "엉뚱한 인물들이 벌이는 유쾌한 소동극", "가볍게 웃을 수 있는 재치 있는 영화"],
  vent: ["악당을 통쾌하게 응징하는 복수극", "시원한 액션으로 스트레스가 풀리는 영화", "억울한 사람이 정의를 되찾는 사이다 이야기"],
  thrill: ["숨 막히는 긴장감과 반전이 있는 스릴러", "푹 빠져들게 하는 추격과 모험", "심장이 두근거리는 서스펜스 영화"],
  think: ["보고 나서 오래 여운이 남는 영화", "삶과 인간에 대해 생각하게 하는 깊은 이야기", "기억·시간·정체성에 대한 철학적인 영화"],
};

// ── 직접 실행할 때: movies.json 전체에 붙이고 분포를 보여 준다 ──
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { movies } = JSON.parse(readFileSync("data/collected/movies.json", "utf8"));
  const exaone = JSON.parse(readFileSync("data/curated/movie-themes.exaone.json", "utf8")).themes;
  const tags = {};
  for (const m of movies) tags[m.id] = classify(m, exaone[m.id] ?? []);
  writeFileSync("data/collected/tags.json", JSON.stringify(tags));

  const count = (f) => {
    const c = {};
    for (const t of Object.values(tags)) for (const x of [].concat(f(t))) c[x] = (c[x] ?? 0) + 1;
    return Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(" · ");
  };
  console.log(`분류 ${movies.length}편`);
  console.log("무게:", count((t) => t.weightLabel));
  console.log("분위기(첫째):", count((t) => t.moods[0]));
  console.log("분위기(전체):", count((t) => t.moods));
  for (const x of DIRECTIONS) console.log(`규칙 ${x}: 0.5 이상 ${Object.values(tags).filter((t) => t.rule[x] >= 0.5).length}편`);
  console.log("피할 소재:", count((t) => t.avoid), `/ 없음 ${Object.values(tags).filter((t) => !t.avoid.length).length}`);

  // 규칙만 쓴 결과를 EXAONE 메모와 비교 (두 쪽 다 있는 영화)
  const both = movies.filter((m) => exaone[m.id]);
  console.log(`\n규칙 vs EXAONE 메모 (${both.length}편, 규칙이 EXAONE과 겹친 비율 = 정밀도, EXAONE 중 규칙이 잡은 비율 = 재현율)`);
  for (const th of THEMES) {
    let r = 0, e = 0, hit = 0;
    for (const m of both) {
      const rr = classify(m).avoid.includes(th);
      const ee = exaone[m.id].includes(th);
      r += rr; e += ee; hit += rr && ee;
    }
    console.log(`  ${th}: 규칙 ${r} · EXAONE ${e} · 겹침 ${hit} · 정밀도 ${r ? Math.round((hit / r) * 100) : "-"}% · 재현율 ${e ? Math.round((hit / e) * 100) : "-"}%`);
  }

  // 눈으로 볼 표본
  const CHECK = ["하치 이야기", "코코", "그녀에게", "쇼생크 탈출", "라라랜드", "어바웃 타임", "인사이드 아웃", "기생충", "올드보이", "범죄도시", "극한직업", "카모메 식당", "리틀 포레스트", "컨저링", "인터스텔라", "미 비포 유", "업", "탑건: 매버릭", "센과 치히로의 행방불명", "쉰들러 리스트", "이터널 선샤인", "써니", "부산행", "소원"];
  for (const t of CHECK) {
    const m = movies.find((x) => x.title === t);
    if (m) console.log(`  ${t} (${m.year}) ${JSON.stringify(tags[m.id])}`);
  }
}
