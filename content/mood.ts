// 상황별 영화 페이지(/mood/...)의 문구와 영화 목록. 검색으로 들어오는 사람을 받는 입구다.
// 영화는 지어낸 것이 아니라, 아래 sentence를 실제 추천 API에 넣어 받은 결과다(받은 날: MOOD_DATE, OTT는 "상관없어요").
// 추천은 받을 때마다 달라질 수 있어서 화면에도 받은 날을 적는다. 목록을 바꿀 때는 다시 받아서 바꾸고, 손으로 영화를 끼워 넣지 않는다.
// movies = 그 문장에 엔진이 고른 영화들 가운데 줄거리를 읽고 상황에 맞는 것만 추린 것(방향 칩을 바꿔 가며 여러 번 받았다).
// line은 그때 AI가 쓴 추천 이유 그대로다. 응답의 rejects(엔진이 뺀 후보)는 싣지 않는다. still = 맨 위에 쓰는 장면(stillTitle 영화의 스틸컷).
// 화면 글자에서 항목을 가운뎃점으로 잇지 않는다(전역 규칙).

export const MOOD_DATE = "2026년 12월 23일";

export const moodUi = {
  indexTitle: "오늘 같은 날 볼 영화",
  indexMetaTitle: "기분별 영화 추천: 오늘 같은 날 볼 영화 | Feelm",
  indexDescription: "퇴근하고 지친 날, 실컷 울고 싶은 날, 혼자 보내는 크리스마스. 그날 기분에 맞는 영화를 Feelm이 골랐어요.",
  indexLead: "기분을 한 줄 적으면 Feelm이 영화를 골라 줘요. 아래는 그렇게 받은 결과예요.",
  home: "첫 화면으로",
  all: "다른 날 보기",
  sentenceLabel: "Feelm에 이렇게 적었어요",
  pickLabel: "Feelm이 고른 영화",
  cta: "내 기분으로 직접 받아 보기",
  ctaBody: "내 오늘은 조금 다르다면",
  dated: (date: string) => `${date}에 Feelm이 추천한 영화 가운데 골라 실었어요. 볼 수 있는 곳은 바뀔 수 있어요.`,
  tmdb: "영화 정보와 포스터는 TMDB에서 가져와요.",
  tmdbNotice: "This product uses the TMDB API but is not endorsed or certified by TMDB.",
  ottSource: "볼 수 있는 곳 정보는 JustWatch 제공",
} as const;

export type MoodPage = {
  slug: string;
  title: string;      // 화면 제목(h1)
  metaTitle: string;  // 검색 결과 제목
  lead: string;
  sentence: string;   // 추천 API에 넣은 문장(우리가 쓴 예시. 이용자가 쓴 문장이 아니다)
  short: string;      // 목록 카드에 쓰는 짧은 이름
  still: string;      // 맨 위 장면의 TMDB 이미지 경로
  stillTitle: string; // 그 장면이 나온 영화 제목(이미지 설명용)
  movies: { id: number; title: string; year: number; poster: string; line: string; ott: string[] }[];
};

export const moodPages: MoodPage[] = [
  {
    "slug": "after-work-tired",
    "title": "퇴근하고 지쳤을 때 볼 영화",
    "short": "퇴근하고 지친 날",
    "metaTitle": "퇴근하고 지쳐서 아무것도 하기 싫은 저녁에 볼 영화",
    "lead": "집에 오면 뭘 고를 힘도 없는 날이 있어요. 그런 저녁에 틀어 두기 좋은 영화예요.",
    "sentence": "퇴근했는데 너무 지쳐서 아무것도 하기 싫어요",
    "still": "/7WBIaphEm09Z8WFBo85kWGxYYkk.jpg",
    "stillTitle": "퍼펙트 데이즈",
    "movies": [
      {
        "id": 976893,
        "title": "퍼펙트 데이즈",
        "year": 2023,
        "poster": "/tD5njVBxiDBEPmBiPOSnmP6AmNt.jpg",
        "line": "반복되는 하루 속 작은 기쁨을 따라가며 편안히 쉬어 갈 수 있어요.",
        "ott": [
          "넷플릭스",
          "왓챠"
        ]
      },
      {
        "id": 375867,
        "title": "파리로 가는 길",
        "year": 2016,
        "poster": "/6oNpznM5BZZzdhFm9ODfgdRRjtj.jpg",
        "line": "음식을 맛보고 아름다운 풍경을 구경하는 낭만 가득한 여정이라 편안하게 쉬어 가기 좋아요.",
        "ott": [
          "왓챠"
        ]
      },
      {
        "id": 594,
        "title": "터미널",
        "year": 2004,
        "poster": "/6BGzYTpKGsMiFwJUUJj1sE7JoXj.jpg",
        "line": "공항에서 먹고 잘 방법부터 궁리하는 빅터와 주변 사람들의 이야기가 부담 없이 웃으며 쉬어 가기 좋아요.",
        "ott": [
          "왓챠",
          "쿠팡플레이"
        ]
      }
    ]
  },
  {
    "slug": "want-to-cry",
    "title": "실컷 울고 싶은 날 볼 영화",
    "short": "실컷 울고 싶은 날",
    "metaTitle": "이유 없이 실컷 울고 싶은 날 볼 영화",
    "lead": "참지 않고 울고 나면 조금 가벼워지는 날이 있어요. 마음 놓고 울 수 있는 영화예요.",
    "sentence": "오늘은 그냥 실컷 울고 싶어요",
    "still": "/aWpReKrSVVUJNWe0U77PpDSIqFE.jpg",
    "stillTitle": "행복을 전하는 편지",
    "movies": [
      {
        "id": 499028,
        "title": "지금 만나러 갑니다",
        "year": 2018,
        "poster": "/lO1P2NinwyzoP0z6uF2qR5SHSOP.jpg",
        "line": "떠난 아내가 돌아와 다시 사랑을 이어가는 이야기가 애틋한 눈물을 끌어내요.",
        "ott": [
          "넷플릭스",
          "웨이브",
          "왓챠",
          "티빙",
          "쿠팡플레이"
        ]
      },
      {
        "id": 205218,
        "title": "웨딩드레스",
        "year": 2010,
        "poster": "/5FJmuYRhdFWAQtoEjIgVQcZiPqI.jpg",
        "line": "엄마와 딸의 이별을 그려 가슴 뭉클하게 울 수 있어요.",
        "ott": [
          "웨이브",
          "왓챠",
          "티빙"
        ]
      },
      {
        "id": 644612,
        "title": "행복을 전하는 편지",
        "year": 2019,
        "poster": "/zXmG5bayu86YPxXTyysoT2O3Xv9.jpg",
        "line": "손 편지에 얽힌 이야기들이 상처를 치유하고 간절한 마음을 전해 위로가 되어 줘요.",
        "ott": [
          "왓챠"
        ]
      }
    ]
  },
  {
    "slug": "no-thinking",
    "title": "아무 생각 없이 볼 영화",
    "short": "아무 생각 하기 싫은 날",
    "metaTitle": "머리 비우고 아무 생각 없이 보기 좋은 영화",
    "lead": "줄거리를 따라가느라 애쓰고 싶지 않은 날에, 그냥 틀어 두면 되는 영화예요.",
    "sentence": "머리 비우고 아무 생각 없이 보고 싶어요",
    "still": "/viU23X3BIycUFf6TOlm9c7TxLgM.jpg",
    "stillTitle": "금발이 너무해",
    "movies": [
      {
        "id": 8835,
        "title": "금발이 너무해",
        "year": 2001,
        "poster": "/fN3beo2iwZqXGJXYBVJ6t1E5mD2.jpg",
        "line": "밝고 자신감 넘치는 엘르의 이야기를 따라가며 엔돌핀 가득한 로맨틱 코미디를 즐길 수 있어요.",
        "ott": [
          "왓챠"
        ]
      },
      {
        "id": 9574,
        "title": "플러버",
        "year": 1997,
        "poster": "/2ppBmON8Z8DsCBBu7JfyZuIQTqp.jpg",
        "line": "탄성 넘치는 초록 물질 플러버와 로봇 조수 위보가 벌이는 소동으로 유쾌하게 웃을 수 있어요.",
        "ott": [
          "디즈니+"
        ]
      },
      {
        "id": 610249,
        "title": "멍뭉이",
        "year": 2023,
        "poster": "/nme0kRiP5jBSKFRLnaLBSn5ny9G.jpg",
        "line": "두 형제가 새 집사를 찾으러 제주도로 떠나고 멍뭉이들이 함께하는 여정이라 편안하게 따라가기 좋아요.",
        "ott": [
          "넷플릭스",
          "웨이브",
          "왓챠",
          "쿠팡플레이"
        ]
      }
    ]
  },
  {
    "slug": "christmas-alone",
    "title": "혼자 보내는 크리스마스에 볼 영화",
    "short": "혼자 보내는 크리스마스",
    "metaTitle": "크리스마스를 혼자 보낼 때 볼 영화",
    "lead": "약속 없는 크리스마스가 조금 쓸쓸할 때, 혼자 봐도 괜찮은 영화예요.",
    "sentence": "크리스마스인데 혼자라서 조금 쓸쓸해요",
    "still": "/lVSj3d2dvTaK3qO9K2aD1W4L7R0.jpg",
    "stillTitle": "내 생애 가장 징글징글한 크리스마스",
    "movies": [
      {
        "id": 852590,
        "title": "크리스마스로부터 1000km",
        "year": 2021,
        "poster": "/AmQCS5l9MZZsfLbNENExSkP1Myj.jpg",
        "line": "마을 사람들이 성탄극을 준비하는 따뜻한 이야기가 크리스마스를 포근하게 채워 줘요.",
        "ott": [
          "넷플릭스"
        ]
      },
      {
        "id": 1208348,
        "title": "렌탈 패밀리: 가족을 빌려드립니다",
        "year": 2025,
        "poster": "/9hcvCoM2tUcYfZU7XDD7UW7DFBO.jpg",
        "line": "타인의 삶 속 빈자리를 채워주는 이야기가 다정한 위로를 건네줘요.",
        "ott": [
          "디즈니+"
        ]
      },
      {
        "id": 9969,
        "title": "내 생애 가장 징글징글한 크리스마스",
        "year": 2006,
        "poster": "/smJDzhYGhl6j9OrucsB7IkMNy82.jpg",
        "line": "크리스마스 장식 경쟁과 마을의 소동이 이어져 가볍게 웃기 좋아요.",
        "ott": [
          "넷플릭스"
        ]
      }
    ]
  },
  {
    "slug": "after-fight",
    "title": "친구랑 다툰 날 볼 영화",
    "short": "친구랑 다툰 날",
    "metaTitle": "친구랑 다투고 마음이 복잡한 밤에 볼 영화",
    "lead": "누구 잘못인지 따지다 지친 밤이 있어요. 잠깐 다른 곳에 마음을 두게 해 주는 영화예요.",
    "sentence": "친한 친구랑 다퉜는데 먼저 연락할지 고민돼요",
    "still": "/xNkHcO9OamYRhb9znPudtkFjePb.jpg",
    "stillTitle": "소울메이트",
    "movies": [
      {
        "id": 617882,
        "title": "소울메이트",
        "year": 2023,
        "poster": "/xAKkGNENcRrwYDmqmXIaGPPELTm.jpg",
        "line": "서로를 단번에 알아본 두 단짝이 함께 자라며 나누는 우정이 마음을 따뜻하게 위로해 줘요.",
        "ott": [
          "넷플릭스",
          "쿠팡플레이"
        ]
      },
      {
        "id": 583903,
        "title": "아워 프렌드",
        "year": 2019,
        "poster": "/s7V4gFshJxkritMYWt90qEnZZzn.jpg",
        "line": "오랜 절친이 힘든 부부를 돕는 이야기라 우정의 온기로 위로받을 수 있어요.",
        "ott": [
          "넷플릭스"
        ]
      },
      {
        "id": 653349,
        "title": "휴가 친구",
        "year": 2021,
        "poster": "/kdnZgD1PfNQmRKWBAFvCsyNfFG7.jpg",
        "line": "멕시코 리조트에서 시작된 유쾌하고 방탕한 휴가 소동이 기분을 환기해 줘요.",
        "ott": [
          "디즈니+"
        ]
      }
    ]
  },
  {
    "slug": "sunday-night",
    "title": "일요일 밤에 볼 영화",
    "short": "일요일 밤",
    "metaTitle": "내일 출근이 싫은 일요일 밤에 볼 영화",
    "lead": "주말이 끝나 가는 게 아쉬운 일요일 밤에, 천천히 보기 좋은 영화예요.",
    "sentence": "내일 출근할 생각에 가라앉는 일요일 밤이에요",
    "still": "/pphcR6dmEJG3zn8ad6gZvn0Cn4j.jpg",
    "stillTitle": "일일시호일",
    "movies": [
      {
        "id": 25656,
        "title": "안경",
        "year": 2007,
        "poster": "/zJbmhE4NihZ3MHC9kFnZ2Imhh6q.jpg",
        "line": "조용한 바닷가 마을에서 사람들이 계획 없이 편안하게 시간을 보내는 모습이 마음을 쉬게 해줘요.",
        "ott": [
          "웨이브",
          "왓챠",
          "티빙"
        ]
      },
      {
        "id": 537552,
        "title": "일일시호일",
        "year": 2018,
        "poster": "/tHKatv8FQ0KIoCwHCjSztVAKgtV.jpg",
        "line": "따스한 찻물이 매일매일을 채우는 이야기가 마음을 차분히 쉬게 해요.",
        "ott": [
          "웨이브"
        ]
      },
      {
        "id": 14163,
        "title": "화이팅! 인도",
        "year": 2007,
        "poster": "/mmFMgEsTRCAGAtwffGpuo3mJsxN.jpg",
        "line": "시련을 비밀 무기로 바꾸며 팀을 이끌어 가는 과정이 다시 해 볼 힘을 북돋아 줘요.",
        "ott": [
          "넷플릭스"
        ]
      }
    ]
  },
  {
    "slug": "good-news",
    "title": "기분 좋은 날 볼 영화",
    "short": "기분 좋은 날",
    "metaTitle": "좋은 일이 있어서 들뜬 날 볼 영화",
    "lead": "좋은 일이 생긴 날은 그 기분을 조금 더 끌고 가고 싶어요. 그럴 때 어울리는 영화예요.",
    "sentence": "좋은 일이 있어서 들뜬 기분이에요",
    "still": "/A8EzeMnCrQfnNZVpULItCbYlK7C.jpg",
    "stillTitle": "작은 아씨들",
    "movies": [
      {
        "id": 359724,
        "title": "포드 V 페라리",
        "year": 2019,
        "poster": "/wBUoWL4z0nsvC9cYT3VCc74X3jE.jpg",
        "line": "불가능해 보이는 목표에 매달리는 두 사람의 이야기가 다시 도전할 힘을 북돋워 줘요.",
        "ott": [
          "디즈니+",
          "쿠팡플레이"
        ]
      },
      {
        "id": 331482,
        "title": "작은 아씨들",
        "year": 2019,
        "poster": "/2kfDJEwZ7Rxo3yz5v6rJlwqtY0W.jpg",
        "line": "자매들이 함께 웃고 서로의 꿈을 응원하는 따뜻한 시간이 기분 좋은 여운을 곁에 두게 해요.",
        "ott": [
          "왓챠",
          "쿠팡플레이"
        ]
      },
      {
        "id": 449563,
        "title": "어쩌다 로맨스",
        "year": 2019,
        "poster": "/p1Z9AlvIMYRHAS5zVI1HW1kXM7I.jpg",
        "line": "로맨틱 코미디의 주인공이 된 건축가의 세상이 뒤집히는 이야기가 유쾌하게 웃음을 줘요.",
        "ott": [
          "넷플릭스"
        ]
      }
    ]
  },
  {
    "slug": "nervous-before",
    "title": "불안해서 잠이 안 올 때 볼 영화",
    "short": "불안해서 잠 안 오는 밤",
    "metaTitle": "발표나 면접을 앞두고 불안한 밤에 볼 영화",
    "lead": "내일 일이 자꾸 떠올라 잠이 안 오는 밤에, 마음을 조금 가라앉혀 주는 영화예요.",
    "sentence": "내일 발표라 자꾸 불안해요",
    "still": "/8hSjOHRY4OUEpqxszYbMdem8z9C.jpg",
    "stillTitle": "월터의 상상은 현실이 된다",
    "movies": [
      {
        "id": 116745,
        "title": "월터의 상상은 현실이 된다",
        "year": 2013,
        "poster": "/88J7DQ0Yn6MIqXaAiTgjyErzPnh.jpg",
        "line": "망설이던 월터가 상상 속 용기를 현실의 모험으로 옮기는 이야기가 다시 해 볼 힘을 북돋아 줘요.",
        "ott": [
          "디즈니+",
          "쿠팡플레이"
        ]
      },
      {
        "id": 743413,
        "title": "따뜻한 포옹",
        "year": 2020,
        "poster": "/45WvrH2bYxK2a2m1MurPSDzTDrI.jpg",
        "line": "음악으로 공감대를 찾으며 서로를 치유하는 이야기가 마음을 차분히 다독여 줘요.",
        "ott": [
          "웨이브",
          "티빙"
        ]
      }
    ]
  },
  {
    "slug": "angry-at-work",
    "title": "회사에서 화난 날 볼 영화",
    "short": "회사에서 화난 날",
    "metaTitle": "회사에서 억울한 일이 있었던 날 볼 영화",
    "lead": "할 말을 다 못 하고 퇴근한 날이 있어요. 대신 속을 풀어 주는 영화예요.",
    "sentence": "회사에서 억울한 일이 있어서 화가 나요",
    "still": "/9srAE8f6r4Ln3i4B7QwuvaewKF.jpg",
    "stillTitle": "뻔뻔한 딕 & 제인",
    "movies": [
      {
        "id": 51540,
        "title": "스트레스를 부르는 그 이름 직장상사",
        "year": 2011,
        "poster": "/s47aHDy7VOsfDCI5knv2xd6dDL7.jpg",
        "line": "직장 상사에게 쌓인 불만이 진지한 계획으로 번지는 코미디라 속을 풀며 보기 좋아요.",
        "ott": [
          "넷플릭스"
        ]
      },
      {
        "id": 7552,
        "title": "뻔뻔한 딕 & 제인",
        "year": 2005,
        "poster": "/gmIPvoyJttj1anrwdd1CsYpDz6T.jpg",
        "line": "회사가 무너진 뒤 딕과 제인이 맞닥뜨리는 일을 코미디로 그려 가볍게 웃을 수 있어요.",
        "ott": [
          "왓챠"
        ]
      },
      {
        "id": 58498,
        "title": "쏜다",
        "year": 2007,
        "poster": "/sfhmc6VtjXnf7T854ZvfnLwSzSZ.jpg",
        "line": "억울한 일을 겪은 만수가 하루 동안 참아 온 마음을 질러버리는 통쾌한 이야기예요.",
        "ott": [
          "웨이브",
          "왓챠",
          "티빙"
        ]
      }
    ]
  },
  {
    "slug": "want-to-laugh",
    "title": "그냥 웃고 싶은 날 볼 영화",
    "short": "그냥 웃고 싶은 날",
    "metaTitle": "별일 없이 크게 웃고 싶은 날 볼 영화",
    "lead": "특별한 이유 없이 웃고 싶은 날에, 가볍게 틀기 좋은 영화예요.",
    "sentence": "별일 없는데 그냥 크게 웃고 싶어요",
    "still": "/ih2xVgeMS8R5WUetYE8Mr9hVTlB.jpg",
    "stillTitle": "나 홀로 집에",
    "movies": [
      {
        "id": 771,
        "title": "나 홀로 집에",
        "year": 1990,
        "poster": "/vqe3WPiHAgCiAHXGVHSJPDG9OgO.jpg",
        "line": "혼자 남은 케빈이 자유를 즐기고 집을 지키는 소동이 이어져 가볍게 웃기 좋아요.",
        "ott": [
          "디즈니+"
        ]
      },
      {
        "id": 11178,
        "title": "엽기적인 그녀",
        "year": 2001,
        "poster": "/h7xTfZbrJ86nzypPvPjwVmxZoHS.jpg",
        "line": "거침없고 예측하기 어려운 그녀와 견우의 황당한 만남이 가벼운 웃음을 줘요.",
        "ott": [
          "넷플릭스",
          "웨이브",
          "왓챠",
          "티빙",
          "쿠팡플레이"
        ]
      },
      {
        "id": 310,
        "title": "브루스 올마이티",
        "year": 2003,
        "poster": "/bIqFRqtvE3pDSgamXGIAbVCxAKG.jpg",
        "line": "전지전능한 능력을 얻은 소시민이 능력을 남발하며 벌이는 소동을 보며 가볍게 웃을 수 있어요.",
        "ott": [
          "디즈니+",
          "쿠팡플레이"
        ]
      }
    ]
  }
];
