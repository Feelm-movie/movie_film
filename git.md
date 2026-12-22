# 깃 규칙 요약

- [`CONTRIBUTING.md`](CONTRIBUTING.md): 사람이 따르는 순서 (브랜치 → 확인 → 최신 main 합치기 → 빌드 → PR → 머지)
- [`CLAUDE.md`](CLAUDE.md): Claude가 지키는 규칙

## 핵심

1. main에 직접 올리지 않아요. main에 머지되면 운영에 바로 배포돼요.
2. 작업마다 최신 main에서 새 브랜치를 만들어요. 이름은 영어로 (`design/…`, `feature/…`, `fix/…`).
3. push 전에 최신 main을 합치고 `npm run build`가 성공하는지 확인해요.
4. 머지는 이태오가 정해요. Claude는 "머지해"라는 말이 있을 때만 머지하고, 자동 머지는 켜지 않아요.
5. 하지 않는 것: `git push --force`, `git reset --hard`, `git rebase`, 승인 없는 커밋과 push.
