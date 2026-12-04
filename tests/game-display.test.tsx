import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { RankCard, RANKS } from "../src/components/hilo-card";
import { ResultBanner, ResultSummary } from "../src/components/result-banner";
import { upgradeResultMessage } from "../src/components/upgrade-dial";
import { AQUARIUM_CANNON_Y, aquariumCannonAngle, aquariumPointFromPointer, nearestAquariumFish } from "../src/lib/fishing-display";

test("Hi-Lo cards show a rank and suit, never an unrelated HP indicator", () => {
  for (const [rank, label] of RANKS.entries()) {
    for (let suit = 0; suit < 4; suit += 1) {
      for (const small of [false, true]) {
        const markup = renderToStaticMarkup(<RankCard rank={rank} suit={suit} small={small} bust />);
        assert.ok(markup.includes(`>${label}<`), `missing rank ${label}`);
        assert.ok(markup.includes(["♠", "♥", "♦", "♣"][suit]), `missing suit ${suit}`);
        assert.doesNotMatch(markup, /\bHP\b/i);
        assert.match(markup, /outline-red-400/);
      }
    }
  }
});

test("result announcements are in flow, opaque and escape result text", () => {
  assert.equal(renderToStaticMarkup(<ResultBanner won={null} text="unused" />), "");
  const win = renderToStaticMarkup(<ResultBanner won text="ชนะ <ดี>" sub="+100 & more" mobileLast />);
  assert.match(win, /role="status"/);
  assert.match(win, /aria-live="polite"/);
  assert.match(win, /aria-atomic="true"/);
  assert.match(win, /class="[^"]*\brelative\b/);
  assert.doesNotMatch(win, /class="[^"]*\babsolute\b/);
  assert.match(win, /bg-\[#073a2f\]/);
  assert.match(win, /ชนะ &lt;ดี&gt;/);
  assert.match(win, /\+100 &amp; more/);
  assert.match(win, /order-last/);
  const loss = renderToStaticMarkup(<ResultBanner won={false} text="Miss" />);
  assert.match(loss, /bg-\[#461a20\]/);
  assert.doesNotMatch(loss, /order-last/);
});

test("the compact copy is visual only and preserves localized text", () => {
  assert.equal(renderToStaticMarkup(<ResultSummary result={null} />), "");
  const result = { won: false, text: "ไม่ได้รางวัล", sub: "−100 พอยต์" };
  const markup = renderToStaticMarkup(<ResultSummary result={result} />);
  assert.match(markup, /data-result-summary/);
  assert.match(markup, /aria-hidden="true"/);
  assert.doesNotMatch(markup, /role="status"/);
  assert.match(markup, /bg-\[#461a20\]/);
  assert.match(markup, /ไม่ได้รางวัล/);
  assert.match(markup, /−100 พอยต์/);
});

test("upgrade messages use the landed result and localize both outcomes", () => {
  assert.deepEqual(upgradeResultMessage(true, 2, false), { won: true, text: "Upgrade successful", sub: "×2.00" });
  assert.deepEqual(upgradeResultMessage(false, 2, false), { won: false, text: "Upgrade unsuccessful", sub: undefined });
  assert.deepEqual(upgradeResultMessage(true, 12, true), { won: true, text: "อัปเกรดสำเร็จ", sub: "×12" });
  assert.deepEqual(upgradeResultMessage(false, null, true), { won: false, text: "อัปเกรดไม่สำเร็จ", sub: undefined });
});

test("aquarium pointer and cannon follow the rendered water's aspect ratio", () => {
  const bounds = { left: 20, top: 100, width: 320, height: 360 };
  assert.deepEqual(aquariumPointFromPointer({ x: 180, y: 280 }, bounds), { x: 480, y: 270 });
  assert.equal(aquariumCannonAngle({ x: 480, y: 0 }, bounds), 0);
  assert.equal(aquariumCannonAngle({ x: 960, y: AQUARIUM_CANNON_Y }, bounds), 90);
  const aim = aquariumPointFromPointer({ x: 260, y: 220 }, bounds);
  const expected = (Math.atan2(220 - (100 + 360 * 0.93), 260 - (20 + 320 / 2)) * 180) / Math.PI + 90;
  assert.ok(Math.abs(aquariumCannonAngle(aim, bounds) - expected) < 1e-9);
});

test("nearest fish uses visible screen-space distance and ignores offscreen or caught fish", () => {
  const aim = { x: 480, y: 270 };
  const fish = [
    { id: "caught", x: 480, y: 270, caught: true },
    { id: "offscreen", x: -1, y: 270 },
    { id: "wide", x: 680, y: 270 },
    { id: "tall", x: 480, y: 400 },
  ];
  assert.equal(nearestAquariumFish(fish, aim, { width: 320, height: 360 })?.id, "wide");
  assert.equal(nearestAquariumFish(fish, aim, { width: 960, height: 540 })?.id, "tall");
  assert.equal(nearestAquariumFish(fish.slice(0, 2), aim, { width: 320, height: 360 }), null);
});
