// Exercise nested locks and CSSOM restoration without needing a browser.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import ts from "typescript";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Setting/removing the overflow shorthand also affects its longhands.
class InlineStyles {
  constructor() { this.values = new Map(); }
  getPropertyValue(name) {
    if (name === "overflow") {
      const x = this.values.get("overflow-x");
      const y = this.values.get("overflow-y");
      return x && y && x.priority === y.priority ? (x.value === y.value ? x.value : `${x.value} ${y.value}`) : "";
    }
    return this.values.get(name)?.value ?? "";
  }
  getPropertyPriority(name) {
    if (name === "overflow") {
      const x = this.values.get("overflow-x");
      const y = this.values.get("overflow-y");
      return x && y && x.priority === y.priority ? x.priority : "";
    }
    return this.values.get(name)?.priority ?? "";
  }
  setProperty(name, value, priority = "") {
    if (name === "overflow") {
      this.setProperty("overflow-x", value, priority);
      this.setProperty("overflow-y", value, priority);
    } else this.values.set(name, { value, priority });
  }
  removeProperty(name) {
    if (name === "overflow") {
      this.values.delete("overflow-x");
      this.values.delete("overflow-y");
    } else this.values.delete(name);
  }
}

function setup(scrollY = 700) {
  const styles = new InlineStyles();
  const rootStyles = new InlineStyles();
  const calls = [];
  const effects = [];
  const window = { scrollY, scrollTo: (x, y) => calls.push([x, y]) };
  const document = { body: { style: styles }, documentElement: { style: rootStyles } };
  const source = fs.readFileSync(path.join(__dirname, "../src/components/ui.tsx"), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  const requireStub = (id) => {
    if (id === "react") return { useEffect: (effect) => effects.push(effect) };
    if (["react/jsx-runtime", "react-dom", "@/lib/utils", "lucide-react"].includes(id)) return {};
    throw new Error(`Unexpected import in scroll-lock test: ${id}`);
  };
  vm.runInNewContext(compiled, { exports, require: requireStub, window, document });
  const lock = (open = true, restoreY) => {
    exports.useBodyScrollLock(open, restoreY);
    return effects.shift()();
  };
  return { styles, rootStyles, calls, window, lock };
}

const properties = ["position", "top", "left", "right", "overflow", "overflow-x", "overflow-y"];
const snapshot = (styles) => properties.map((name) => [styles.getPropertyValue(name), styles.getPropertyPriority(name)]);

test("locks both scrollports without moving the body and restores priorities", () => {
  const { styles, rootStyles, calls, lock } = setup();
  styles.setProperty("position", "relative", "important");
  styles.setProperty("top", "3px");
  styles.setProperty("overflow-x", "hidden");
  styles.setProperty("overflow-y", "scroll", "important");
  rootStyles.setProperty("overflow-x", "clip");
  rootStyles.setProperty("overflow-y", "auto", "important");
  const bodyBefore = snapshot(styles);
  const rootBefore = snapshot(rootStyles);

  const release = lock();
  assert.equal(styles.getPropertyValue("position"), "relative");
  assert.equal(styles.getPropertyValue("top"), "3px");
  assert.equal(styles.getPropertyValue("overflow-y"), "hidden");
  assert.equal(rootStyles.getPropertyValue("overflow-y"), "hidden");
  release();
  assert.deepEqual(snapshot(styles), bodyBefore);
  assert.deepEqual(snapshot(rootStyles), rootBefore);
  assert.deepEqual(calls, [[0, 700]]);
});

test("nested locks release only after the final overlay and cleanup is idempotent", () => {
  const { styles, rootStyles, calls, lock } = setup();
  const releaseFirst = lock();
  const releaseSecond = lock();
  releaseFirst();
  releaseFirst();
  assert.equal(styles.getPropertyValue("overflow-y"), "hidden");
  assert.equal(rootStyles.getPropertyValue("overflow-y"), "hidden");
  assert.deepEqual(calls, []);
  releaseSecond();
  releaseSecond();
  assert.equal(styles.getPropertyValue("overflow-y"), "");
  assert.equal(rootStyles.getPropertyValue("overflow-y"), "");
  assert.deepEqual(calls, [[0, 700]]);
});

test("drawer restores the position captured before header expansion", () => {
  const { styles, calls, lock } = setup(1001);
  const release = lock(true, 700);
  assert.equal(styles.getPropertyValue("position"), "");
  assert.equal(styles.getPropertyValue("top"), "");
  release();
  assert.deepEqual(calls, [[0, 700]]);
});

test("negative Safari overscroll is clamped and closed overlays do nothing", () => {
  const { styles, rootStyles, calls, lock } = setup(-12);
  assert.equal(lock(false), undefined);
  assert.equal(styles.getPropertyValue("overflow-y"), "");
  assert.equal(rootStyles.getPropertyValue("overflow-y"), "");
  const release = lock();
  release();
  assert.deepEqual(calls, [[0, 0]]);
});
