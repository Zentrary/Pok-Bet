// CHANGED: the browser-tab title is now one table for the whole site, so it can be checked in Node.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import ts from "typescript";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function load() {
  const source = fs.readFileSync(path.join(__dirname, "../src/lib/page-titles.ts"), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, { exports, require: () => ({}), RegExp, String, Array, Error });
  return exports;
}

/** Every route the app actually ships, with dynamic segments replaced by a sample id. */
function appRoutes() {
  const root = path.join(__dirname, "../src/app");
  const routes = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === "page.tsx") {
        const rel = path.relative(root, dir).split(path.sep).join("/");
        const route = "/" + rel.replace(/\[[^\]]+\]/g, "sample-id").replace(/^\/$/, "");
        routes.push(route === "" ? "/" : route);
      }
    }
  };
  walk(root);
  return routes;
}

test("the brand always leads and the page name always follows", () => {
  const { formatPageTitle, tabTitleFor, pageTitleFor } = load();
  assert.equal(formatPageTitle("Crash"), "TCGBet | Crash");
  assert.equal(formatPageTitle("  แครช  "), "TCGBet | แครช");
  assert.equal(formatPageTitle(""), "TCGBet");
  assert.equal(formatPageTitle(null), "TCGBet");
  assert.equal(tabTitleFor("/games/crash", "en"), "TCGBet | Crash");
  assert.equal(tabTitleFor("/games/crash", "th"), "TCGBet | แครช");
  assert.equal(pageTitleFor("/", "th"), "แพลตฟอร์มเปิดซองการ์ดออนไลน์");
  assert.equal(pageTitleFor("/", "en"), "Online card-pack platform");
  assert.equal(tabTitleFor("/account/game-guide", "en"), "TCGBet | Game guide");
  assert.equal(tabTitleFor("/account/game-guide", "th"), "TCGBet | คู่มือเกม");
  // never the old "Crash | TCGBet" shape, never a dangling separator
  for (const route of appRoutes()) {
    const title = tabTitleFor(route, "th");
    assert.ok(title.startsWith("TCGBet | "), `${route} → ${title}`);
    assert.ok(!title.endsWith("|"), `${route} keeps a dangling separator`);
    assert.equal((title.match(/\|/g) ?? []).length, 1, `${route} has one separator`);
  }
});

test("paths are normalised, so trailing slashes and queries still resolve", () => {
  const { pageTitleFor, tabTitleFor } = load();
  assert.equal(pageTitleFor("/games/crash/", "en"), "Crash");
  assert.equal(pageTitleFor("/games/crash?tab=auto", "en"), "Crash");
  assert.equal(pageTitleFor("//games//crash", "en"), "Crash");
  assert.equal(tabTitleFor("/packs?page=2", "th"), "TCGBet | ซองการ์ดทั้งหมด");
});

test("each language gets its own page name, and the pairs are real translations", () => {
  const { pageTitleFor } = load();
  const thai = pageTitleFor("/account/vault", "th");
  const english = pageTitleFor("/account/vault", "en");
  assert.equal(thai, "คลังการ์ด");
  assert.equal(english, "My vault");
  assert.notEqual(thai, english);

  const games = ["upgrade", "tradeup", "casebreak", "crash", "mines", "plinko", "limbo", "dice", "wheel", "keno", "coinflip", "hilo", "tower", "chicken", "blackjack", "baccarat", "roulette", "sicbo", "updown", "pokdeng", "videopoker", "bingo", "fishing", "lootbox"];
  for (const id of games) {
    const th = pageTitleFor(`/games/${id}`, "th");
    const en = pageTitleFor(`/games/${id}`, "en");
    assert.ok(th.length > 0 && en.length > 0, `${id} has both names`);
    assert.notEqual(th, en, `${id} translates`);
  }
});

test("every route in src/app has a page name of its own (no silent fallback)", () => {
  const { pageTitleFor, pageTitleFor: _, ...rest } = load();
  void _;
  void rest;
  const fallbackTh = pageTitleFor("/definitely-not-a-route", "th");
  const routes = appRoutes().filter((route) => route !== "/");
  assert.ok(routes.length > 40, `found ${routes.length} routes`);
  for (const route of routes) {
    const th = pageTitleFor(route, "th");
    const en = pageTitleFor(route, "en");
    assert.notEqual(th, fallbackTh, `${route} is missing from the title table`);
    assert.ok(!th.includes("undefined") && !en.includes("undefined"));
  }
});

test("entity pages start from a neutral name that the page then overrides", () => {
  const { pageTitleFor } = load();
  assert.equal(pageTitleFor("/packs/base-set-1999", "th"), "ซองการ์ด");
  assert.equal(pageTitleFor("/packs/base-set-1999", "en"), "Pack");
  assert.equal(pageTitleFor("/games/lootbox/gem-vault", "en"), "Loot box");
  assert.equal(pageTitleFor("/admin/games/lootbox/new", "en"), "New loot box");
  assert.equal(pageTitleFor("/admin/games/lootbox/1234", "en"), "Edit loot box");
  assert.equal(pageTitleFor("/admin/users/abc", "en"), "Member");
  assert.equal(pageTitleFor("/admin/games/crash", "en"), "Game settings");
});
