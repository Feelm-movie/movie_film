# feelm

**한 줄 쓰면, 내 OTT에 있는 영화 딱 한 편.**
지금 기분을 한 줄로 쓰면 그 마음을 읽고, 내가 쓰는 OTT에서 지금 볼 수 있는 영화 한 편을 골라 주는 감정 큐레이션 웹이에요.

* 데모(서비스 주소): https://moviefilm-kappa.vercel.app
* 만든 사람: 이태오 (기획, 디자인, 개발, 운영)
* 처음 기획서(2차 팀 때 쓴 PRD): [`docs/designs/feelm-v1.md`](docs/designs/feelm-v1.md). 지금은 이 문서가 아니라 저장소 주인의 결정을 따라요
* Figma 디자인 파일: https://www.figma.com/design/RgPit6KEmHAgYa7SO1k0NZ

### Figma에서 보는 순서

|페이지|담긴 것|
|---|---|
|[01 데모 컴포넌트](https://www.figma.com/design/RgPit6KEmHAgYa7SO1k0NZ?node-id=34-105)|처음 데모 때 만든 기본 부품(버튼, 입력창, 카드, 내비게이션, 피드백)|
|[02 데모 화면](https://www.figma.com/design/RgPit6KEmHAgYa7SO1k0NZ?node-id=34-107)|처음 데모 화면(홈, AI 추천, 테마별 영화, 영화 일기, 찜, 프로필, 설정), 데스크톱 1440과 모바일 390|
|[03 최종 컴포넌트](https://www.figma.com/design/RgPit6KEmHAgYa7SO1k0NZ?node-id=556-705)|지금 서비스에서 쓰는 부품(화면 컴포넌트, 흐름 부품, OTT 로고 칩, 아이콘, 포스터 색 카드, 기록 타자기 아이콘)|
|[04 최종 화면](https://www.figma.com/design/RgPit6KEmHAgYa7SO1k0NZ?node-id=556-706)|2차 최종 흐름 01부터 11까지, 12/10 멘토 의견 반영 수정, 3차 기록 기능 화면|

색과 글자 변수는 `Foundations` 페이지에, 날짜별 작업 기록은 구분선 아래 페이지(11/28부터 3차까지)에 그대로 있어요.

## 1\. 서비스 소개

**왜 만들었나요?** 볼 영화를 고르다 30분을 쓰고 아무것도 못 본 채 자는 밤이 많아요. 11/22 설문 37명 중 17명(46%)이 "추천받고 또 골라야 했다"고 답했어요. 추천 서비스가 목록을 주면 결국 또 고르게 돼요.

**feelm은 이렇게 달라요**

|특징|설명|
|-|-|
|딱 한 편|목록 대신 한 편만 골라 줘요. 고르는 피로가 없어요|
|내 OTT에 있는 영화만|처음에 고른 OTT(넷플릭스·티빙 등)에서 지금 볼 수 있는 영화 중에서만 추천해요|
|같은 감정도 원하는 걸 한 번 묻기|"슬퍼"라도 실컷 울고 싶은지, 기분을 바꾸고 싶은지 **딱 한 번** 묻고 그 방향으로 골라요|
|고민한 과정이 보이는 추천|고르는 과정 연출, 고민했던 후보와 뺀 이유, 건네는 한마디를 보여 줘요|
|먼저 본 사람들의 반응|관객 댓글을 요약한 한 줄 반응(AI 요약 표시)을 보여 줘요|
|안전|위기 표현이 보이면 영화보다 상담 안내(109)를 먼저 보여 줘요. 마음이 약할 때 상처가 될 수 있는 영화는 추천에서 빼요|
|개인정보|사용자가 쓴 문장 원문은 DB·GA·서버 로그에 남기지 않아요|

## 2\. 서비스 흐름과 실행 방법

### 사용자 흐름

```
(처음 온 사람만) "어디서 보세요?" → 내 OTT 고르기 (또는 "상관없어요"로 넘어가기)
   │
   ▼
첫 화면: 한 줄 쓰기(또는 예시 칩) · 위에 "내 OTT: ○○ ✎" 한 줄 (눌러서 바꾸기)
   │
   ▼  /api/emotion ── 위기 단어가 보이면 → 상담 안내(109)
감정 읽기 → 감정별 "방향 칩" 한 번 고르기 (예: 실컷 울기 / 위로받기 / 그냥 골라 주세요)
   │
   ▼  /api/recommend
고르는 과정 연출 → 추천 1편
   (포스터·줄거리·평점, 건네는 말, 고민했던 후보와 뺀 이유, 먼저 본 사람들 반응, 보러 가기)
   │
   ├─ 보러 가기 → OTT의 작품 화면(안 되면 검색 화면)으로 이동
   └─ 좋아요/싫어요 · 다시 추천 (싫어요한 영화는 다시 나오지 않음)

기록 탭: 3D 타자기 책장에서 타자기를 골라 그날의 마음을 한 줄 찍고, 본 영화는 서랍에 꽂혀요
   (기록은 이 기기에만 저장되고 서버로 보내지 않아요)
```

### 정해 둔 제품 원칙

|원칙|내용|
|-|-|
|5편 중 1편|고르기 AI가 매기는 5편 순위에서 1편을 보여 줘요. 5편 목록은 줄이지 않아요|
|광고 없음|수익은 타자기 제공에서 나와요. 무료 타자기는 Feelm 기본, 유선형, 곡선형 3대이고 나머지 9대는 잠겨 있어요|
|기록은 기기에만|쓴 글은 브라우저 저장소에만 있고, 우리도 볼 수 없어요|
|모든 기기 같은 3D|기기 등급에 따라 2D로 바꾸지 않아요. 겉모습이 같은 최적화만 해요. 3D가 아예 실패할 때만 사진 화면으로 대신해요|

### 추천이 만들어지는 과정 (서버)

```
사용자 문장
  → ① 나누기 AI: 감정 문장 / 경험 문장 / 조심할 상황으로 나눔
  → ② 임베딩: 문장을 숫자 벡터로 바꿈
  → ③ Supabase 영화 표(1,182편)에서 비슷한 영화 검색
  → ④ 코드가 거르기: 내 OTT·안전 기준·최근 추천받은 영화·싫어요
       → 점수 위쪽 30편에서 12편을 무작위로 골라(유명 영화는 6편까지) 같은 영화가 되풀이되지 않게
  → ⑤ 고르기 AI: 12편의 프로필 글을 읽고 5편 순위 + 건네는 말 + 뺀 이유
  → ⑥ TMDB로 실제 영화 확인(포스터·OTT·등급) → 1위 추천
```

* 위험하거나 상처가 될 수 있는 영화를 빼는 일은 AI가 아니라 **코드**가 해요. AI에는 이미 걸러진 후보만 보내요.
* 전체 시간 예산은 17초예요. 앞 단계가 일찍 실패하면 예비 로직(AI가 후보를 직접 고르고 TMDB로 확인)으로 넘어가요.

### 실행 방법

필요한 것: Node.js 20 이상

```bat
git clone https://github.com/taeolee1310/movie_film.git
cd movie_film
npm install
npm run dev -- --hostname 127.0.0.1
```

브라우저에서 http://127.0.0.1:3000 을 열어요.

**키 없이도 돌아가요.** `.env.local`이 없으면 서버가 정해진 모양의 가짜 응답을 돌려줘서 화면 흐름을 끝까지 확인할 수 있어요. 실제 추천을 보려면 `.env.local`에 아래 이름으로 값을 넣어요. 값은 깃에 올리지 않고, 새 키를 만들면 이름만 `.env.example`에 적어요.

|환경변수|쓰는 곳|없으면|
|-|-|-|
|`OPENAI_API_KEY`|감정 읽기, 추천 AI|가짜 응답|
|`TMDB_API_KEY`|영화 확인(포스터, OTT, 등급)|가짜 응답|
|`RECOMMEND_ENGINE=rag`|영화 표 검색 방식(RAG) 켜기|예비 로직으로 추천|
|`AI_GATEWAY_API_KEY`|임베딩(Vercel AI Gateway)|RAG 꺼짐|
|`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`|영화 표 검색, 위기 안내 횟수|RAG 꺼짐|
|`OPENAI_MODEL`|AI 모델 이름 (기본 `gpt-6-luna`)|기본값 사용|

### 명령

|명령|하는 일|
|-|-|
|`npm run dev`|개발 서버|
|`npm run build`|운영 빌드. push 전에 꼭 성공해야 해요|
|`npm run lint`|ESLint|
|`npm run test:e2e`|Playwright 회귀 테스트. 빌드한 뒤 3210 포트로 띄워 핵심 흐름, 기록, 온보딩 등을 확인해요|
|`npm run build:toss`|토스 앱인토스용 정적 빌드(`out/`)|
|`node --import ./lib/server/__tests__/register.mjs --test lib/server/__tests__/trace.test.mjs`|서버 단위 테스트. 파일을 하나씩 지정해요(폴더째 넘기면 Windows에서 실패)|

### 기술 스택

Next.js 16(App Router), React 19, TypeScript, three.js(3D 책장, Draco), Supabase(Postgres + pgvector), OpenAI API, Vercel AI Gateway, TMDB API, Vercel, GA4, Playwright

### 폴더 지도

|폴더|담긴 것|
|-|-|
|`app/page.tsx`, `app/layout.tsx`|첫 화면과 전체 틀|
|`app/components/`|화면 컴포넌트(입력, 결과, 기록, 3D 책장 `ShelfScene`, 온보딩 등)|
|`app/globals.css`|색, 글자, 여백 토큰|
|`app/api/`|서버 API(`emotion`, `recommend`, `comments`, `warm`)|
|`lib/client/`|브라우저 쪽 도구(GA `analytics.ts`, 기록, 타자기, 소리, 햅틱)|
|`lib/server/`|서버 로직(추천, RAG, 안전 거르기). 맨 위에 `import "server-only"`|
|`types/api.ts`|API 모양과 GA 이벤트 이름(`GA_EVENTS`)|
|`content/copy.ts`|화면에 나오는 모든 문구|
|`public/`|이미지, 3D 모델(`shelf.glb`), 타자 소리|
|`supabase/`|DB 표 정의와 마이그레이션|
|`scripts/`|영화, OTT 데이터 수집과 토스 빌드|
|`tests/`|Playwright 회귀 테스트|
|`docs/`|기획서, 개발 가이드, 마케팅, 지난 팀 기록|

## 3\. 작업 흐름

혼자 만들고 운영하는 프로젝트예요. 순서는 [`CONTRIBUTING.md`](CONTRIBUTING.md)에, Claude가 지킬 규칙은 [`CLAUDE.md`](CLAUDE.md)에 있어요.

1. 작업마다 최신 main에서 새 브랜치를 만들어요(`design/…`, `fix/…`, `feature/…`). main에 직접 커밋하지 않아요.
2. 화면과 애니메이션, GA 이벤트는 로컬 개발 서버(127.0.0.1)에서 ego-browser로 확인해요. 운영 주소는 브라우저로 열지 않아요(GA 숫자가 섞여요).
3. 회귀 테스트는 `npm run test:e2e`로 돌려요. 햅틱이나 손으로 미는 느낌은 실제 폰에서 봐요.
4. 최신 main을 합치고 `npm run build`가 성공하면 push하고 PR을 올려요.
5. 확인이 끝나면 main에 머지해요. **main에 머지되면 바로 운영(moviefilm-kappa.vercel.app)에 배포돼요.**

### 측정(GA4)

* 이벤트는 `lib/client/analytics.ts`의 `track()`으로만 보내고, 이름은 `types/api.ts`의 `GA_EVENTS`에 있어요.
* 사용자가 쓴 문장은 어떤 이벤트에도 넣지 않아요.
* 개발하는 기기의 접속은 `traffic_type=internal`로 표시해서 집계에서 빼요.

## 4\. AI 사용 지도

서비스 안에서 AI가 하는 일이에요.

|단계|AI|하는 일|AI에게 보내지 않는 것|
|-|-|-|-|
|감정 읽기|OpenAI `gpt-6-luna`|한 줄에서 감정 8개 중 하나와 어울리는 방향 읽기|위기 단어 확인은 AI 전에 코드가 먼저|
|나누기|OpenAI `gpt-6-luna`|문장을 감정 / 경험 / 조심할 상황으로 나누기|-|
|임베딩|Google `gemini-embedding-001` (Vercel AI Gateway 경유)|문장을 숫자 벡터로 바꿔 비슷한 영화 찾기|학습에 쓰이지 않는 연결만 사용|
|고르기|OpenAI `gpt-6-luna`|걸러진 12편 중 5편 순위, 건네는 말, 뺀 이유|사용자 문장 원문, TMDB 내용(약관)|
|영화 데이터 준비 (미리)|Gemini, Claude|KMDb 줄거리, 위키백과, YouTube 댓글로 영화 프로필 글과 한줄 반응 만들기|개인정보, 비하 표현은 미리 제거|

AI 결과는 코드가 다시 확인해요. 뺀 이유가 너무 길거나, 결말을 말하거나, 글에 없는 사실을 쓰면 기본 문구로 바꿔요.

만드는 과정에서는 Claude Code로 기획, 디자인(Figma MCP), 화면, 서버, 테스트를 함께 했어요.

## 5\. 지난 팀 기록

feelm은 이태오의 아이디어와 데모에서 시작했어요. 11월 2차 과정에서는 5명(박우현 PO, 신동훈 서버, 정민주 화면, 이태오 기획과 디자인, 임서영 마케팅)이 함께 만들었고, 12/2부터는 저장소를 `taeolee1310/movie_film`으로 옮겨 이태오가 혼자 이어 가고 있어요.

그때의 기록은 지우지 않고 남겨 두었어요. 지금 작업 규칙은 아니에요.

* 위임로그: [`docs/위임로그/`](docs/위임로그/) (팀, 사람별)
* 처음 기획서: [`docs/designs/feelm-v1.md`](docs/designs/feelm-v1.md)
* 개발 가이드: [`docs/guides/dev-guide.md`](docs/guides/dev-guide.md)
