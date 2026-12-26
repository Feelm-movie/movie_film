// 화면에 보이는 문구를 모아 두는 곳. 화면 코드는 문구를 직접 쓰지 않고 여기서 가져온다.
// ⚠️ 지금 들어 있는 문구는 모두 임시(더미)예요. 민주가 홈 화면을 만들면서 v1 시안(prototype)의 문구로 자리만 채워 둔 것이라,
//    태오님이 확정 문구로 바꿔 주세요. 키 이름(왼쪽)은 화면 코드가 쓰고 있으니 그대로 두고 값(오른쪽)만 바꾸면 돼요.
import type { ApiError, DirectionId, EmotionId, MoodId, OttId } from "@/types/api";

// ── 화면 문구 (태오) ─────────────────────────────────────────

export const copy = {
  logoLabel: "Feelm 처음으로",

  // 첫 화면(입력)
  input: {
    title: "오늘 어떤 하루였어요?\n딱 한 편만 골라 드릴게요.",
    guide: "지금 마음을 한 줄로 적거나, 아래에서 골라 주세요.",
    chipsLabel: "예시",
    label: "지금 마음을 한 줄로 적어 주세요",
    placeholder: "예) 오늘 회사에서 혼나서 너무 지쳤어요",
    // 입력창 안에서 돌아가며 보이는 예시 문장(11/30 태오 시안). 감정이 겹치지 않게 골랐다: 지침 · 무기력 · 기쁨 · 화남 · 외로움 · 불안 · 슬픔.
    // 폰(360px)에서도 한 줄에 들어가게 띄어쓰기 포함 18자 안으로 쓴다. 화면이 이것을 쓰므로 위 placeholder는 지워도 된다
    hintPrefix: "예)",
    hints: [
      "오늘 회사에서 혼나서 너무 지쳤어요",
      "아무것도 하기 싫은 일요일 밤이에요",
      "좋은 일이 있어서 들뜬 기분이에요",
      "친구랑 다투고 마음이 복잡해요",
      "혼자 있는 저녁이 조금 쓸쓸해요",
      "내일 발표라 자꾸 불안해요",
      "그냥 실컷 울고 싶은 날이에요",
    ],
    submit: "보내기",
    tooLong: "조금 길어요. 300자 안으로 줄여 주세요.", // 300자를 다 채웠을 때 입력창 아래 (QA 하-1)
    privacy:
      "입력한 문구는 AI(OpenAI·Google)로 보내지지만 학습에는 쓰이지 않고, 우리 서버에 저장하지 않아요.", // 추천 RAG가 문장을 Google 임베딩으로도 보내서 바꿈(11/30, 태오 승인)
    // 개인정보 안내를 한 줄 + ⓘ 말풍선으로 나눈 문구(11/30 태오). 화면에서 아래 세 개로 바꾸면 위 privacy는 지워도 된다
    privacyLine: "문장은 AI 추천에만 쓰고, 우리 서버에는 남기지 않아요.", // 입력창 아래 한 줄. 처음 쓸 때부터 AI가 고른다는 것을 알린다(12/22)
    // 개인정보 처리방침과 이용약관으로 가는 길 (12/22). 입력창 아래 안내 줄 밑에 작게 둔다
    aboutLink: "Feelm 소개", // 소개 페이지(/about)로 가는 링크
    legalPrivacy: "개인정보 처리방침",
    legalTerms: "이용약관",
    privacyTip:
      "문장은 영화를 고르기 위해 AI(OpenAI)에 전달돼요. Feelm은 문장을 저장하지 않아요.", // ⓘ 말풍선 본문 ("30일"은 동훈님 확인 전)
    privacyTipLabel: "문장이 어떻게 쓰이는지", // ⓘ 버튼의 스크린 리더용 이름
  },

  // 예시 칩. id는 서버·GA로 보내는 값이라 바꾸지 않는다 (문구만 바꾼다)
  // wish: 감정 없이 바람만 말하는 칩에 적는다. AI가 문장에서 바람을 못 읽었을 때 이 방향을 미리 강조하고 "그냥 골라 주세요"도 이쪽으로 간다(12/12).
  //       우리가 쓴 문장이라 뜻을 우리가 안다. 실제로 AI는 "가볍게 볼 거예요"에서 감정도 바람도 읽지 않았다. 문구를 바꾸면 wish도 같이 본다
  chips: [
    { id: "chip_1", label: "너무 지쳤어요" },
    { id: "chip_2", label: "기분 최고예요" },
    { id: "chip_3", label: "아무 생각 하기 싫어요" },
    { id: "chip_4", label: "울고 싶어요" },
    { id: "chip_5", label: "가볍게 볼 거예요", wish: "laugh" },
  ],

  // 내 OTT 고르기 (입력창 위의 한 줄)
  ott: {
    question: "어디서 보세요?",
    any: "상관없어요",
    done: "다 골랐어요",
    mine: "내 OTT",
    edit: "내 OTT 바꾸기",
    // 처음 온 사람에게 첫 화면보다 먼저 나오는 질문 하나짜리 화면(11/30 태오 비교 시안). 제목과 버튼은 위의 question · done · any를 같이 쓴다
    firstGuide: "고른 곳에 있는 영화로 찾아 드려요.\n여러 곳을 골라도 돼요.", // 왜 묻는지 한 줄
    firstLater: "나중에 언제든 바꿀 수 있어요.", // 버튼 아래 한 줄
    // 처음 온 사람에게 첫 질문보다 먼저 나오는 온보딩 (12/23 태오: 직접 눌러 보는 것은 피로하니 저절로 흘러가는 모션으로).
    // 네 장면은 저절로 넘어가고 마지막 장면(나이대와 성별)에서만 기다린다. 2장면의 칩은 실제 화면 문구(direction)를 그대로 쓴다
    onboard: {
      label: "Feelm 소개",
      skip: "건너뛰기",
      next: "다음 장면",
      steps: ["한 줄", "방향", "한 편", "기록", "나"],
      stepsLabel: "진행 단계",
      // 장면마다 위에 뜨는 제목. 네 줄이 한 문장처럼 이어진다
      titles: [
        "오늘 마음을\n한 줄로 적으면",
        "어떤 영화가 필요한지\n살며시 물어보고",
        "내 OTT에 있는 영화 중\n딱 한 편을 골라 드려요",
        "보고 난 마음은\n종이에 남겨 두세요",
        "마지막으로\n두 가지만 알려 주세요",
      ],
      filmLine: "오늘 너무 지쳤어요",
      filmPick: "오늘의 한 편",
      filmCard: "잔잔하게\n흘러가는 영화",
      filmDate: "오늘의 기록",
      filmNote: "별일 없는 하루가\n이렇게 다정했나.",
      // 5장면 (12/22 태오): 나이대와 성별만 묻는다. 이름, 연락처처럼 누구인지 알 수 있는 것은 묻지 않는다
      s4Hint: "어떤 분들이 Feelm을 찾는지 알기 위해서예요.\n이름이나 연락처는 묻지 않아요.",
      s4Age: "나이",
      s4Ages: [
        { id: "10s", label: "10대" },
        { id: "20s", label: "20대" },
        { id: "30s", label: "30대" },
        { id: "40s", label: "40대" },
        { id: "50plus", label: "50대+" },
      ],
      s4Gender: "성별",
      s4Genders: [
        { id: "female", label: "여성" },
        { id: "male", label: "남성" },
        { id: "none", label: "선택 안 함" },
      ],
      start: "내 OTT 고르고 시작하기",
    },
    names: {
      netflix: "넷플릭스",
      tving: "티빙",
      coupang: "쿠팡플레이",
      disney: "디즈니+",
      wavve: "웨이브",
      watcha: "왓챠",
    } satisfies Record<OttId, string>,
  },

  // 보낸 뒤: 읽는 중 · 결과 · 오류
  reading: {
    status: "이야기를 다시 읽고 있어요…",
    finding: "어울리는 영화를 찾고 있어요…", // 방향을 고른 뒤 추천을 기다릴 때 (임시 문구)
    slow: "조금만 더 고민할게요",
  },
  // 서비스 의견 남기기 팝업 (시안 2026-11-26). 제목·설명·질문은 서영님의 구글폼과 같은 문구
  opinion: {
    title: "Feelm은 어떠셨나요?",
    desc: "더 좋은 영화 추천 경험을 만들 수 있도록 여러분의 솔직한 이야기를 들려주세요.",
    scaleLabel: "Feelm의 영화 추천은 만족스러우셨나요?",
    scale: [
      "아쉬웠어요",
      "조금 아쉬웠어요",
      "보통이에요",
      "좋았어요",
      "너무 좋았어요",
    ], // 이모지 5단계의 설명 (화면 읽기 프로그램용)
    low: "아쉬웠어요",
    high: "너무 좋았어요",
    placeholder: "좋았던 점이나 아쉬웠던 점을 자유롭게 남겨주세요.",
    privacy: "이름·연락처 같은 개인정보는 적지 말아 주세요.",
    submit: "의견 보내기",
    sending: "보내는 중…",
    note: "보내주신 의견은 서비스 개선에 활용되며, 개별 답변은 제공되지 않습니다.",
    done: "소중한 의견 감사합니다!\n더 좋은 영화 추천 경험으로 보답할게요.",
    failed: "의견을 보내지 못했어요.",
    openForm: "구글폼에서 남기기",
    close: "닫기",
  },
  // 본 뒤 만족도 카드 (12/3 태오): '보러 가기'를 누르고 3시간 넘게 지나 다시 오면 첫 화면에 한 번 뜬다
  // 기록 (12/21 태오, Platen 참고): 날짜마다 종이 한 장
  journal: {
    tabsLabel: "화면 이동",
    tabHome: "홈",
    tabJournal: "기록",
    title: "기록",
    mood: "오늘의 마음",
    movie: "오늘의 한 편",
    // 본 영화가 없는 장: 빈 칸을 숨기지 않고 영화를 고르러 가는 길을 둔다(일기장으로 오해하지 않게)
    noMovie: "아직 고른 영화가 없어요",
    findMovie: "영화 추천받기",
    after: "영화를 본 후 마음",
    noAfter: "아직 적은 글이 없어요",
    write: "기록 쓰기",
    edit: "기록 고치기",
    resume: "쓰던 글 이어 쓰기", // 아직 찍지 않은 글이 있는 장(12/26)
    placeholder: "영화를 보고 든 마음을 남겨 보세요",
    save: "종이에 찍기",
    cancel: "그만 쓰기",
    // 이 기기의 저장 공간이 꽉 찼거나 막혀 있을 때(12/26). 쓴 글은 종이에 그대로 남아 있다
    saveFailed:
      "이 기기에 저장하지 못했어요. 쓴 글을 복사해 두고, 저장 공간을 비운 뒤 다시 해 주세요.",
    noteFull: "한 장이 다 찼어요.", // 1500자를 다 채웠을 때 글자 수 앞
    empty: "아직 기록이 없어요.\n오늘 기분을 한 줄 쓰면\n첫 장이 생겨요.",
    privacy: "기록은 이 기기에만 남아요.",
    // 기록 보관: 기기를 바꿀 때 파일로 옮긴다
    exportFile: "기록 전체 내보내기",
    importFile: "기록 가져오기",
    exported:
      "기록 파일을 저장했어요. 휴대폰을 초기화하기 전에 클라우드나 메일처럼 기기 밖으로 옮겨 두세요.",
    exportShared:
      "기록 파일을 내보냈어요. 새 기기에서 기록 가져오기로 되살릴 수 있어요.",
    imported: (n: number) =>
      n > 0 ? `${n}장을 가져왔어요.` : "이미 모두 있는 기록이에요.",
    importFailed: "Feelm 기록 파일이 아니에요.",
    prev: "이전 장",
    next: "다음 장",
    page: (i: number, n: number) => `${n}장 중 ${i}장`,
    // 타자기 고르기 (처음 기록에 들어왔을 때)
    introTitle: "오늘을 타자기로 남겨요",
    introBody: "하루 한 장, 한 줄이면 돼요.\n기록은 이 기기에만 남아요.",
    // 기록이 사라지는 경우 (12/22 태오): 기록은 브라우저 저장소에만 있어서, 시크릿 모드 창을 닫거나 사이트 데이터를 지우면 함께 지워진다.
    // 책장 여는 말 아래와 기록 화면의 보관 버튼 위에 같은 뜻으로 보인다
    introNote:
      "기록은 이 기기의 브라우저에만 남아요.\n시크릿 모드로 쓰거나 쿠키와 사이트 데이터를 지우면 사라져요.",
    backupNote:
      "시크릿 모드로 쓰거나 브라우저의 쿠키와 사이트 데이터를 지우면 기록이 사라져요. 오래 두려면 파일로 내보내 두세요.",
    shelfTitle: "어떤 타자기로 쓸까요?",
    shelfLabel: "타자기 고르기",
    nextShelf: "다음 책장",
    // 책장의 서랍과 그 안의 기록 목록을 같은 이름으로 부른다(12/23 태오)
    posters: "보관함",
    archiveOpen: "보관함 보기",
    archiveCard: "기록 펼쳐 보기",
    archiveMonth: (y: number, m: number) => `${y}년 ${m}월`,
    archiveDay: (d: number) => `${d}일`,
    sheets: (n: number) => `${n}장`,
    // 보관함 맨 아래(12/23 태오)
    archiveNote:
      "기록은 이 기기에만 있어요.\n휴대폰이나 브라우저를 초기화하면 사라져요.",
    toShelf: "책장 보기",
    // 쓰는 종이에서 보관함으로 바로 오갈 때(12/24 태오)
    toPaper: "쓰던 종이로 돌아가기",
    archiveViews: "보관함 보는 방식",
    archiveGrid: "포스터로 보기",
    archiveList: "목록으로 보기",
    // 영화 없이 쓴 날의 포스터 아래 이름
    archiveOwn: "그날의 글",
    seen: "봤어요",
    // 관람평: 기록과 따로, 영화에 대한 한 줄만 적어 그 영화의 한줄평으로 올린다(12/21 태오). 기록은 가져오지 않는다
    share: "관람평 따로 적어 보기",
    shareTitle: "관람평 한 줄",
    shareNotice:
      "영화에 대한 관람평만 한 줄로 적어요. 지금 쓴 기록은 반영되지 않아요. 적은 한 줄은 이 영화를 추천받은 다른 사람에게 보여요.",
    shareLabel: "관람평",
    shareMood: "보고 나서 어땠나요",
    shareSend: "올리기",
    shareClose: "닫기",
    shared: "관람평을 올렸어요",
    seenOn: "본 영화",
    postersClose: "포스터 넣기",
    posterRemoveHint: "꾹 눌러 위로 밀면 보관함에서 빠져요",
    posterRemoved: (title: string) => `${title} 포스터를 보관함에서 뺐어요`,
    posterEmpty: "아직 남긴 기록이 없어요",
    // 기록 지우기(12/24 태오): 포스터와 기록은 함께 지워진다
    erase: "지우기",
    eraseKeep: "그대로 두기",
    eraseAsk: "이 기록을 지울까요? 되살릴 수 없어요.",
    eraseWithPoster: "보관함의 포스터도 함께 빠져요.",
    eraseShared: "올린 관람평은 남아 있어요.",
    erasePoster: (n: number) =>
      n > 1
        ? `이 영화에 쓴 기록 ${n}장도 함께 지워져요. 되살릴 수 없어요.`
        : "이 영화에 쓴 기록도 함께 지워져요. 되살릴 수 없어요.",
    erased: "기록을 지웠어요",
    // 기록을 이미지로 (12/26 태오): 이미지에는 버튼 없이 종이, 포스터, 글만 들어간다
    image: "이미지로 저장",
    imageOffer: "이 기록, 이미지로도 남겨 볼까요?", // 글을 막 찍은 뒤에 올라오는 카드
    imageTitle: "기록 이미지",
    imageAlt: (title: string) => `${title} 기록 이미지`,
    imageFoot: "저마다의 삶에 저마다의 영화",
    imageMaking: "이미지를 만들고 있어요",
    imageFailed: "이미지를 만들지 못했어요.",
    imageRetry: "다시 만들기",
    imageCut: (n: number) => `글이 길어서 앞의 ${n}장까지만 담았어요.`,
    imageShare: "공유하기",
    imageShareOrSave: "저장하거나 공유하기",
    imageSave: "이미지 저장",
    imageSaved: "이미지를 저장했어요.",
    imageSaveFailed: "이미지를 저장하지 못했어요.",
    imageHold: "저장이 안 되면 이미지를 꾹 눌러 저장해 주세요.",
    imageClose: "닫기",
    posterWrite: "기록하러 가기",
    prevShelf: "이전 책장",
    pick: "이 타자기로 쓰기",
    // 잠긴 타자기(12/21 태오): 기본 타자기와 맨 윗줄 두 대만 무료다
    locked: "잠긴 타자기예요",
    lockedHint: "기본 타자기와 유선형, 곡선형은 무료예요",
    lockedAsked: "곧 열 수 있게 준비하고 있어요",
    tryIt: (name: string) => `${name} 돌려 보고 눌러 보기`,
    change: "타자기 바꾸기",
    soundOn: "소리 켜기",
    soundOff: "소리 끄기",
    emptySlot: "곧 들어올 자리",
    // 타자기 이름(임시, 12/21): 태오가 정하면 바꾼다
    typewriters: {
      feelm_original: "Feelm 타자기",
      type01_heavy_desktop: "클래식 탁상",
      type02_streamlined: "유선형",
      type03_compact_retro: "컴팩트",
      type04_curved: "곡선형",
      type05_antique: "앤티크",
      type06_office_traveler: "트래블러",
      type07_art_deco: "아르데코",
      type08_luxury_compact: "럭스 컴팩트",
      type09_retro_pop: "레트로 팝",
      type10_workhorse: "워크호스",
      type11_index_dial: "다이얼",
    },
  },
  review: {
    label: "지난번 추천 영화",
    question: "보고 나서 기분은 어땠어요?",
    // GA review_submit의 after_mood 값과 짝: bad · okay · good · not_yet
    choices: [
      { mood: "bad", label: "별로였어요" },
      { mood: "okay", label: "그저 그랬어요" },
      { mood: "good", label: "좋아졌어요" },
    ],
    notYet: "아직 안 봤어요",
    // 답마다 실제로 하는 일과 맞춘다(12/3): 좋아졌어요 → 결이 비슷한 영화를 조금 앞세움, 별로였어요 → 뺌, 나머지 → 추천에 쓰지 않음
    thanks: "알려 주셔서 고마워요.",
    thanksGood: "다행이에요. 다음엔 이 영화와 결이 비슷한 쪽으로 골라 볼게요.",
    thanksBad: "아쉬웠군요. 이 영화는 다음 추천에서 뺄게요.",
    close: "닫기",
    // 한줄평 (12/3, docs/designs/comments-v1.md): 표정을 고르면 펼쳐진다. 아직 안 봤어요에는 열지 않는다
    commentLabel: "한 줄로 남겨 주세요 (선택)",
    commentPlaceholder: "예) 끝나고 여운이 오래 남아요",
    commentNotice: "남긴 글은 이 영화를 추천받은 다른 사람에게 보여요.",
    commentSend: "남기기",
    commentSending: "보내는 중…",
    commentSkip: "건너뛰기",
    commentShown: "남겨 주셔서 고마워요. 다른 분들께 보여 드릴게요.",
    commentHeld: "고마워요. 확인한 뒤에 올라가요.",
    // 서버 거절(CommentError)마다 칸 아래에 띄운다
    commentError: {
      too_short: "두 글자 이상 써 주세요.",
      too_long: "40자 안으로 줄여 주세요.",
      not_allowed: "링크나 연락처는 남길 수 없어요.",
      rate_limited: "오늘은 더 남길 수 없어요. 건너뛰어 주세요.",
      unavailable: "지금은 남길 수 없어요. 건너뛰어 주세요.",
      invalid_input: "보내지 못했어요. 다시 눌러 주세요.",
      network: "보내지 못했어요. 다시 눌러 주세요.",
    },
  },
  // 감정 방향 한 번 묻기 (임시 문구. v1 시안에서 가져옴)
  direction: {
    lead: "지금 마음이", // 뒤에 feel이 붙는다: "지금 마음이 지쳐 있군요"
    feel: {
      sad: "슬프군요",
      tired: "지쳐 있군요",
      anxious: "불안하군요",
      angry: "화가 나 있군요",
      lonely: "외롭군요",
      listless: "축 처져 있군요",
      excited: "설레는군요",
      happy: "기쁘군요",
    } satisfies Record<EmotionId, string>,
    question: "지금은 어떤 영화가 필요하세요?",
    // 감정을 못 읽었을 때 바로 보여 주는 방향 칩 넷 (태오 시안 11/30). 어느 감정에도 통하는 것으로, 감정별 칩과 같은 말을 쓴다
    unknownLabels: {
      rest: "아무 생각 없이 쉬고 싶어요",
      laugh: "웃고 싶어요",
      thrill: "다른 데 푹 빠지고 싶어요",
      energy: "힘을 얻고 싶어요",
    },
    // 문장에서 읽은 바람이 그 감정의 칩 목록에 없을 때 맨 앞에 더하는 칩 문구 (설계 v2)
    anyLabels: {
      cry: "실컷 울고 싶어요",
      comfort: "위로받고 싶어요",
      shift: "기분을 바꾸고 싶어요",
      stay: "이 기분 그대로 있고 싶어요",
      rest: "아무 생각 없이 쉬고 싶어요",
      energy: "힘을 얻고 싶어요",
      laugh: "웃고 싶어요",
      thrill: "다른 데 푹 빠지고 싶어요",
      vent: "속 시원해지고 싶어요",
      think: "여운을 느끼고 싶어요",
    } satisfies Record<DirectionId, string>,
    // 방향 칩 문구. 같은 방향 ID라도 감정에 따라 문구가 다를 수 있다 (예: comfort)
    labels: {
      sad: {
        cry: "실컷 울고 싶어요",
        comfort: "위로받고 싶어요",
        shift: "기분을 바꾸고 싶어요",
        stay: "이 기분 그대로 있고 싶어요",
      },
      tired: {
        rest: "아무 생각 없이 쉬고 싶어요",
        energy: "힘을 얻고 싶어요",
        laugh: "웃고 싶어요",
      },
      anxious: {
        comfort: "마음을 가라앉히고 싶어요",
        thrill: "다른 데 푹 빠지고 싶어요",
        energy: "힘을 얻고 싶어요",
      },
      angry: {
        vent: "속 시원해지고 싶어요",
        laugh: "웃고 싶어요",
        comfort: "마음을 가라앉히고 싶어요",
      },
      lonely: {
        comfort: "위로받고 싶어요",
        cry: "실컷 울고 싶어요",
        laugh: "웃고 싶어요",
        stay: "이 기분 그대로 있고 싶어요",
      },
      listless: {
        rest: "아무 생각 없이 쉬고 싶어요",
        energy: "힘을 얻고 싶어요",
        thrill: "다른 데 푹 빠지고 싶어요",
      },
      excited: {
        stay: "이 기분 그대로 있고 싶어요",
        thrill: "더 두근거리고 싶어요",
        laugh: "웃고 싶어요",
      },
      happy: {
        thrill: "신나게 즐기고 싶어요",
        laugh: "웃고 싶어요",
        think: "여운을 느끼고 싶어요",
      },
    } satisfies Record<EmotionId, Partial<Record<DirectionId, string>>>,
    skip: "그냥 골라 주세요",
    notThis: "이 감정이 아니에요",
    // 다른 감정 고르기 (12/26 태오): 틀리게 읽었을 때 문장을 다시 쓰지 않고 감정만 바꾼다
    fix: {
      open: "감정을 직접 고를게요", // 감정을 단정하지 않은 화면에서 "이 감정이 아니에요" 자리에 온다
      question: "지금 마음에 가까운 걸 골라 주세요",
      labels: {
        sad: "슬퍼요",
        tired: "지쳤어요",
        anxious: "불안해요",
        angry: "화가 나요",
        lonely: "외로워요",
        listless: "축 처져요",
        excited: "설레요",
        happy: "기뻐요",
      } satisfies Record<EmotionId, string>,
      rewrite: "문장을 다시 쓸게요",
    },
    // 남은 단계 게이지를 스크린리더로 읽어 주는 말 (화면에는 막대만 보인다)
    stepsLabel: "추천까지 남은 단계",
    stepsText: (now: number, all: number) => `${all}단계 중 ${now}단계`,
    // 방향 칩을 고른 뒤 한 번 더 묻기 (12/23 태오). 고른 칩의 문장을 받아 주고, 영화의 결을 묻는다.
    // "장르"라는 말은 쓰지 않는다(태오: 너무 직관적으로 물으면 멋이 없다). 글을 쓰게 하지 않고 한 번 누르면 끝난다(12/23 QA: 지친 사람은 길게 쓰지 않는다)
    mood: {
      // 고른 칩 문장을 받아 주는 말: "아무 생각 없이 쉬고 싶어요" → "아무 생각 없이 쉬고 싶으시군요."
      // 방향 칩 문구는 모두 "싶어요"로 끝난다. 다른 끝맺음을 쓰게 되면 여기도 같이 고친다
      echo: (label: string) => `${label.replace(/싶어요$/, "싶으시군요")}.`,
      question: "어떤 결의 영화가 곁에 있으면 좋을까요?",
      // 결 이름. 방향마다 이 중 세 개가 보인다(types/api.ts의 DIRECTION_MOODS)
      labels: {
        calm: "잔잔하게 흘러가는",
        cheerful: "슬며시 웃음이 나는",
        warm: "마음이 따뜻해지는",
        flutter: "살며시 설레는",
        heavy: "가슴이 먹먹해지는",
        dreamy: "꿈결처럼 아득한",
        punchy: "속이 뻥 뚫리는",
        tense: "숨죽이고 보게 되는",
        eerie: "등골이 서늘해지는",
      } satisfies Record<MoodId, string>,
      skip: "알아서 골라 주세요",
      back: "다시 고를게요", // 방향 칩으로 돌아간다
    },
  },
  // 고르는 과정 연출 (임시 문구. v1 시안에서 가져옴)
  picking: {
    comparing: (count: number) => `후보 ${count}편을 비교하고 있어요…`,
    chosen: "한 편 골랐어요",
    skip: "결과 바로 볼게요", // 고르는 과정을 건너뛰고 바로 결과로 (QA 중-7)
  },
  result: {
    picked: "하나 골랐어요",
    again: "처음으로",
    // 결과 화면 (임시 문구. v1 시안에서 가져옴)
    poster: "포스터", // 포스터 이미지 설명: "기생충 포스터"
    adultBadge: "19", // 청소년관람불가 영화의 제목 옆 배지
    adultLabel: "청소년 관람불가",
    ratingSource: "TMDB", // 평점 줄: "★ 8.5 TMDB 1.8만 명"
    tenThousand: "만",
    votesUnit: "명",
    runtimeUnit: "분",
    reason: "고른 이유",
    // 결과의 말과 고른 이유가 AI가 만든 글이라는 고지. 결과 화면의 "고른 이유" 카드 아래에 늘 보인다 (앱인토스 서비스 오픈 정책: AI가 만든 결과는 분명히 표시)
    aiNotice: "추천하는 말과 고른 이유는 AI가 만들었어요.",
    overview: "줄거리",
    // 한줄평 칸 (12/3 태오, docs/designs/comments-v1.md). 누가 쓴 글인지 제목 옆 ⓘ 아이콘의 말풍선으로 밝힌다
    audienceTitle: "먼저 본 사람들",
    audienceSource: "Feelm에서 이 영화를 보고 온 사람들이 남긴 글이에요",
    // 아직 한 줄도 없을 때. 칸을 숨기지 않고 채울 길을 알려 준다
    audienceEmpty:
      "아직 남긴 사람이 없어요. 보고 나서 첫 한줄평을 남겨 주세요.",
    // 표정 이름(화면 읽기 프로그램용). 만족도 카드의 choices와 같은 말
    audienceMood: {
      bad: "별로였어요",
      okay: "그저 그랬어요",
      good: "좋아졌어요",
    },
    // 제목 옆 전체 인원: "먼저 본 사람들 · 12명"
    audienceCount: (n: number) => `${n}명`,
    // 표정별 인원 줄을 화면 읽기 프로그램이 읽는 문장: "좋아졌어요 8명, 그저 그랬어요 3명, 별로였어요 1명"
    audienceBreakdown: (parts: { label: string; n: number }[]) =>
      parts.map((p) => `${p.label} ${p.n}명`).join(", "),
    report: "신고",
    // 신고 창 (12/3 태오). 의견이 다른 글은 신고 대상이 아니라는 걸 먼저 알리고, 규칙 위반 4가지 중에서만 고르게 한다
    reportDialog: {
      title: "이 한줄평을 신고할까요?",
      notice:
        "생각이 다른 글은 신고할 수 없어요. 아래에 해당할 때만 골라 주세요.",
      reasonsLabel: "신고 사유",
      reasons: {
        spoiler: "결말·반전을 말해요",
        abuse: "욕설·비하가 있어요",
        ad: "광고·연락처가 있어요",
        offtopic: "이 영화와 상관없는 글이에요",
      },
      submit: "신고하기",
      cancel: "취소",
    },
    reported: "신고했어요. 확인해 볼게요.",
    yearSuffix: "년 개봉",
    retry: "다른 영화 추천", // 같은 감정·방향으로 다시 추천받는다 (GA retry_click)
    // 오늘 남은 추천 횟수 (12/3 태오). 처음부터 보여 주면 "아껴 써야 하나" 싶어서, 3번 남았을 때부터만 "다른 영화 추천" 아래에 보여 준다.
    // 사이에 숫자가 들어간다: "오늘 추천은 3번 남았어요". 0번이면 last
    remaining: {
      before: "오늘 추천은 ",
      after: "번 남았어요",
      last: "오늘 추천은 이번이 마지막이에요",
    },
    // 추천받은 영화 공유하기 (12/23). 보내는 글에는 쓴 문장과 감정을 넣지 않는다
    share: {
      button: "이 영화 공유하기",
      message: (title: string) => `오늘 Feelm이 골라 준 영화, <${title}>\n기분을 한 줄 적으면 볼 영화를 한 편 골라 줘요.`,
      copied: "복사했어요. 원하는 곳에 붙여 넣어 주세요",
      failed: "공유창을 열지 못했어요. 다시 눌러 주세요",
    },
    opinion: "서비스 의견 남기기", // 누르면 아래 opinion 팝업이 열린다
    considered: "다른 후보도 고민했어요",
    // 고민했던 후보를 결과의 영화로 바꿀 때 (태오 시안 11/30). 기본은 딱 1편이고, 더 끌리는 후보가 있는 사람만 한 번 더 눌러 바꾼다
    swap: {
      button: "이 영화로 볼게요",
      first: "처음에 골라 드린 영화예요.", // 바꾼 뒤, 처음 추천작 옆 뺀 이유 자리에 붙는 말
      notMine: "내 OTT에는 없어요",
      nowhere: "지금은 볼 수 있는 곳이 없어요", // 볼 곳이 없어 바꿀 수 없는 후보. 버튼 자리에 나온다
    },
    feedback: {
      label: "이번 영화 추천은 어떠셨나요?",
      like: "추천 만족해요", // 좋아요 (GA feedback_like)
      dislike: "이 영화 제외하기", // 싫어요 (GA feedback_dislike)
      thanks: "알려 주셔서 고마워요",
    },
    // 고른 OTT에 없어서 다른 OTT의 영화를 추천했을 때, "지금 볼 수 있는 곳" 위의 안내 한 줄 (태오님 확정 문구 2026-11-27, 태오님 허락을 받고 민주가 적음).
    // 사이에 OTT 이름이 들어간다: "고른 곳엔 없어서, 넷플릭스·티빙에서 볼 수 있는 영화로 찾았어요."
    notOnMyOtt: {
      before: "고른 곳엔 없어서, ",
      after: "에서 볼 수 있는 영화로 찾았어요.",
    },
    watch: {
      label: "지금 볼 수 있는 곳",
      count: "곳",
      goShort: "보러 가기", // 폰의 아래 고정 버튼: 로고 옆에 이것만 쓴다(화면 낭독기에는 "넷플릭스에서 보러 가기"로 읽힌다)
      go: "에서 보러 가기", // 앞에 OTT 이름이 붙는다: "넷플릭스에서 보러 가기"
      newTab: "새 창",
      source: "JustWatch 제공",
    },
    tmdb: "영화 정보와 포스터는 TMDB에서 가져와요.",
    tmdbNotice:
      "This product uses the TMDB API but is not endorsed or certified by TMDB.",
  },
  error: {
    retry: "다시 시도",
    back: "처음으로",
    // 오류 코드별 문구. network는 서버 응답을 못 받았을 때(연결 끊김·20초 초과) 화면이 쓰는 값
    messages: {
      invalid_input: "지금 마음을 한 줄로 다시 적어 주세요.",
      rate_limited: "잠깐 쉬었다가 다시 해 주세요.",
      daily_cap: "오늘 추천은 여기까지예요.\n내일 다시 만나요.", // 하루 한도(기기당 10번)를 다 씀. 아래 today 목록이 같이 나온다
      budget_exhausted: "오늘은 추천을 쉬어요.\n내일 다시 만나요.",
      timeout: "지금 조금 느려요.\n다시 해 볼까요?",
      ai_invalid: "고르다가 길을 잃었어요.\n다시 해 볼까요?",
      no_provider: "지금은 볼 수 있는 곳이 없어요.",
      network: "추천을 불러오지 못했어요.\n다시 해 볼까요?",
    } satisfies Record<ApiError | "network", string>,
  },

  // 하루 추천 한도를 다 썼을 때, 오류 문구 아래에 오늘 만난 영화를 다시 보여 준다 (12/3 태오). 막다른 길 대신 보러 가기로 이어지게
  today: {
    label: "오늘 만난 영화",
    go: "에서 보기", // 앞에 OTT 이름이 붙는다: "넷플릭스에서 보기"
  },

  // "다른 영화 추천"을 거듭 눌러 이 감정·방향으로 보여 줄 영화를 다 보여 줬을 때의 안내 (태오님 시안 문구 2026-11-27, 태오님 허락을 받고 민주가 적음).
  // 서버 오류가 아니라서 error에 넣지 않았다. 앞에서 본 영화를 다시 꺼내지 않고 이 안내를 띄운다
  noMore: {
    message: "이 마음에 맞는 영화는\n다 보여 드렸어요.",
    fresh: "다른 마음으로 찾기", // 첫 화면으로
    back: "방금 영화 다시 보기", // 직전 결과로
  },

  // 위기 표현 안내 (시안 문구. 109 운영 시간·비용은 공식 안내 확인 뒤에 넣는다)
  crisis: {
    title: "오늘 마음이 많이 무거웠나 봐요.",
    body: "영화보다 먼저, 이야기를 들어 줄 곳을 알려 드리고 싶어요. 자살예방 상담전화 109예요.",
    call: "109에 전화하기",
    pcHint: "휴대폰으로 109를 누르면 연결돼요.",
    next: "영화 추천 계속 볼게요",
  },
} as const;

// ── 소개 문구 (서영) ─────────────────────────────────────────
// 첫 화면 소개·검색 노출 문구는 서영님이 여기에 추가해요.

// 링크 공유 카드(오픈그래프): 카카오톡·슬랙 등에 링크를 붙였을 때 보이는 제목·설명 (서영님 확정 문구 2026-11-27, 서영님 허락을 받고 민주가 적음)
export const share = {
  title: "Feelm: 기분에 딱 맞는 영화 한 편",
  description: "오늘 기분을 적으면 내 OTT에서 바로 볼 영화를 골라 드려요",
} as const;
