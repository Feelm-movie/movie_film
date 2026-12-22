# 작업 순서 (1인)

feelm은 이태오가 기획부터 디자인, 개발, 운영까지 혼자 하는 프로젝트예요. 이 문서는 사람이 따르는 깃 순서이고, Claude가 지킬 규칙은 [`CLAUDE.md`](CLAUDE.md)에 있어요.

## 1. main에 직접 올리지 않기

`main`에 머지되면 운영(https://moviefilm-kappa.vercel.app)에 바로 배포돼요. 그래서 `main`에는 직접 커밋하거나 push하지 않고, 늘 브랜치와 PR을 거쳐요.

## 2. 작업마다 새 브랜치

```bash
git switch main
git pull
git switch -c design/typewriter-lock
```

- 이름은 영어로: 디자인 `design/…`, 기능 `feature/…`, 버그 `fix/…`, 문서 `docs/…`. Vercel 미리보기 주소에서 한글이 깨져요.
- 브랜치 하나에 작업 하나. 머지한 브랜치는 다시 쓰지 않아요.

## 3. 확인

- 화면, 애니메이션, GA 이벤트: `npm run dev -- --hostname 127.0.0.1`로 띄우고 ego-browser로 확인해요. 운영 주소는 브라우저로 열지 않아요(GA 숫자가 섞여요).
- 회귀 테스트: `npm run test:e2e` (빌드한 뒤 3210 포트에서 돌아요). 다른 체크아웃이 같은 포트로 테스트를 돌리고 있으면 결과가 섞이니 한 번에 하나만 돌려요.
- 햅틱, 손으로 미는 느낌, 뒤로 가기 제스처는 실제 폰(아이폰, 갤럭시)에서 봐요.

## 4. push 전에 최신 main 합치기

```bash
git switch main
git pull
git switch design/typewriter-lock
git merge main
npm run build
```

- `npm run build`가 성공해야 push해요.
- `package-lock.json` 충돌은 손으로 고치지 않아요.
  ```bash
  git checkout --theirs package-lock.json
  npm install
  git add package-lock.json
  ```

## 5. 커밋 메시지

```
[디자인] 기능: 책장 타자기 잠금

- 기본 타자기와 유선형, 곡선형만 무료
작성자: 이태오
```

- 제목: `[영역] 유형: 한 줄 요약`
  - 영역: `디자인`, `화면`, `서버`, `문서`, `공통`(API 모양, 패키지)
  - 유형: `기능`, `수정`, `디자인`, `리팩터`, `문서`
- 이번 작업과 관계없는 변경은 커밋에 넣지 않아요.

## 6. PR과 머지

```bash
git push -u origin design/typewriter-lock
```

PR 본문은 세 칸으로 적어요.

```
## 한 일
## 확인한 것   (ego-browser, 회귀 테스트, Vercel 미리보기에서 본 것)
## 요청        (남은 일이나 실기기 확인할 것, 없으면 "없음")
```

Vercel 미리보기에서 한 번 더 보고 머지해요. 머지가 곧 배포예요.

## 7. 하지 않기

- `git push --force`, `git reset --hard`, `git rebase`
- `.env.local` 같은 비밀 키 파일 올리기. 실수로 올렸으면 지워도 기록에 남으니 키를 새로 발급해요.
