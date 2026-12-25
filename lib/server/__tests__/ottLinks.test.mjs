// 보러 가기 주소 표(data/local/ott-links.json)와 그 표를 읽는 detailUrl을 확인하는 테스트.
// 실행: node --import ./lib/server/__tests__/register.mjs --test lib/server/__tests__/ottLinks.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { detailUrl } from "../tmdb.ts";

const { links } = JSON.parse(readFileSync(new URL("../../../data/local/ott-links.json", import.meta.url), "utf8"));
const SHAPE = { netflix: /^\d+$/, disney: /^entity-[0-9a-f-]{36}$/, tving: /^M\w+$/, watcha: /^m\w+$/ };

test("번호 모양이 OTT마다 맞다", () => {
  for (const [id, o] of Object.entries(links))
    for (const [ott, ref] of Object.entries(o)) assert.match(ref, SHAPE[ott] ?? /$^/, `${id} ${ott} ${ref}`);
});

test("한 작품 번호가 두 영화에 붙지 않는다", () => {
  const seen = new Map();
  for (const [id, o] of Object.entries(links))
    for (const [ott, ref] of Object.entries(o)) {
      assert.equal(seen.get(ott + ref), undefined, `${ott} ${ref}: ${seen.get(ott + ref)} / ${id}`);
      seen.set(ott + ref, id);
    }
});

test("표에 있으면 상세 주소, 없으면 null", () => {
  const [id, o] = Object.entries(links).find(([, x]) => x.tving);
  assert.equal(detailUrl(Number(id), "tving"), `https://www.tving.com/contents/${o.tving}`);
  assert.equal(detailUrl(-1, "tving"), null);
  assert.equal(detailUrl(Number(id), "wavve"), null); // 웨이브는 번호를 구할 공개 자료가 없다
});

test("같은 제목의 다른 영화로 이어지지 않는다: 2022년 중독이 2002년 중독(M000131305)으로 가지 않는다", () => {
  const owner = Object.entries(links).find(([, o]) => o.tving === "M000131305")?.[0];
  const movies = JSON.parse(readFileSync(new URL("../../../data/local/movies.rag.json", import.meta.url), "utf8"));
  const m = (Array.isArray(movies) ? movies : movies.movies).find((x) => String(x.id) === owner);
  assert.equal(m?.year, 2002);
});

// 12/25에 위키데이터 번호가 다른 영화를 가리키던 것들. 표를 다시 만들 때 되돌아가지 않게 붙잡아 둔다
test("위키데이터가 틀렸던 영화가 제 번호로 이어진다", () => {
  for (const [title, year, ref] of [["터널", 2016, "M000368554"], ["도굴", 2020, "M000350734"], ["만남의 광장", 2007, "M000276935"], ["명량", 2014, "M000368664"]]) {
    const list = JSON.parse(readFileSync(new URL("../../../data/local/movies.rag.json", import.meta.url), "utf8"));
    const m = (Array.isArray(list) ? list : list.movies).find((x) => x.title === title && x.year === year);
    assert.equal(links[String(m?.id)]?.tving, ref, `${title} ${year}`);
  }
});
