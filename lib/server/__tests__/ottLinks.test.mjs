// 보러 가기 주소 표(data/local/ott-links.json)와 그 표를 읽는 detailUrl을 확인하는 테스트.
// 실행: node --import ./lib/server/__tests__/register.mjs --test lib/server/__tests__/ottLinks.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { coupangOf, detailUrl, paidOtts, realOtts } from "../tmdb.ts";

const { links, absent, found, paid } = JSON.parse(readFileSync(new URL("../../../data/local/ott-links.json", import.meta.url), "utf8"));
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

test("실제 목록에 없는 OTT는 숨기고, 볼 곳이 안 남으면 찾아 둔 곳을 잇는다", () => {
  const id = Number(Object.keys(absent).find((i) => absent[i].length === 1 && absent[i][0] === "watcha" && !found[i]));
  assert.deepEqual(realOtts(id, ["watcha", "netflix", "coupang"]), ["netflix", "coupang"]);
  assert.deepEqual(realOtts(id, ["watcha"]), []); // 끝까지 없으면 있다고 소개하지 않는다
  const f = Number(Object.keys(found).find((i) => found[i][0] === "tving"));
  assert.deepEqual(realOtts(f, ["watcha"]), found[f]);
  const ok = Number(Object.keys(links).find((i) => links[i].watcha && !absent[i]));
  assert.deepEqual(realOtts(ok, ["watcha", "wavve"]), ["watcha", "wavve"]);
});

test("찾아서 이은 곳은 모두 상세 주소가 있다", () => {
  assert.ok(Object.keys(found).length > 0);
  for (const [id, l] of Object.entries(found)) for (const ott of l) assert.ok(detailUrl(Number(id), ott), `${id} ${ott}`);
});

test("숨길 목록은 확인할 수 있는 티빙, 왓챠, 쿠팡플레이만, 상세 주소가 있는 OTT는 들어가지 않는다", () => {
  for (const [id, l] of Object.entries(absent))
    for (const ott of l) {
      assert.ok(["tving", "watcha", "coupang"].includes(ott));
      assert.equal(links[id]?.[ott], undefined, `${id} ${ott}`);
    }
});

test("따로 결제하는 곳은 구독으로 볼 곳이 하나도 없을 때만, 쿠팡플레이는 작품 번호로 잇는다", () => {
  // 쿠팡플레이 구독으로 볼 수 있으면(덩케르크, 화양연화) 결제 목록이 아니라 구독으로 잇는다
  for (const id of [374720, 843]) {
    assert.match(coupangOf(id), /^https:\/\/www\.coupangplay\.com\/content\/[0-9a-f-]{36}$/);
    assert.deepEqual(paidOtts(id), {});
  }
  const gump = paidOtts(13); // 포레스트 검프: 왓챠에 있다고 나왔지만 실제로는 쿠팡플레이에서 결제하고 본다
  assert.match(gump.coupang, /^[0-9a-f-]{36}$/);
  for (const [id, p] of Object.entries(paid)) {
    assert.ok(absent[id] && !found[id], id);
    for (const [ott, ref] of Object.entries(p)) assert.ok(ott === "wavve" ? ref === "" : ott === "coupang" && /^[0-9a-f-]{36}$/.test(ref), `${id} ${ott}`);
  }
  assert.deepEqual(paidOtts(-1), {});
});

test("쿠팡플레이에서 내려간 작품으로는 잇지 않는다", () => {
  const { gone } = JSON.parse(readFileSync(new URL("../../../data/local/coupang-gone.json", import.meta.url), "utf8"));
  const { movies } = JSON.parse(readFileSync(new URL("../../../data/local/coupang-matched.json", import.meta.url), "utf8"));
  for (const id of new Set([...Object.keys(movies), ...Object.keys(paid)])) {
    const url = coupangOf(Number(id)) ?? "";
    assert.ok(!gone.some((g) => url.endsWith(g) || paid[id]?.coupang === g), id);
  }
});
