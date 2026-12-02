// CHANGED: exercise the shared hook without adding a browser or test-runner dependency.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import ts from "typescript";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Model the CSSOM behavior that setting/removing `overflow` also affects its longhands.
class InlineStyles {
  constructor() {
    this.values = new Map();
  }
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
      return;
    }
    this.values.set(name, { value: value === "-0px" ? "0px" : value, priority });
  }
  removeProperty(name) {
    if (name === "overflow") {
      this.values.delete("overflow-x");
      this.values.delete("overflow-y");
      return;
    }
    this.values.delete(name);
  }
}

function setup(scrollY = 700) {
  const styles = new InlineStyles();
  const calls = [];
  const effects = [];
  const window = { scrollY, scrollTo: (x, y) => calls.push([x, y]) };
  const document = { body: { style: styles } };
  const source = fs.readFileSync(path.join(__dirname, "../src/components/ui.tsx"), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  const requireStub = (id) => {
    if (id === "react") return { useEffect: (effect) => effects.push(effect) };
    if (["react/jsx-runtime", "@/lib/utils", "lucide-react"].includes(id)) return {};
    throw new Error(`Unexpected import in scroll-lock test: ${id}`);
  };
  vm.runInNewContext(compiled, { exports, require: requireStub, window, document });
  const lock = (open = true, restoreY) => {
    exports.useBodyScrollLock(open, restoreY);
    return effects.shift()();
  };
  return { styles, calls, window, lock };
}

test("restores inline styles and longhand priorities after locking", () => {
  const { styles, calls, lock } = setup();
  styles.setProperty("position", "relative", "important");
  styles.setProperty("top", "3px");
  styles.setProperty("overflow-x", "hidden");
  styles.setProperty("overflow-y", "scroll", "important");
  const properties = ["position", "top", "left", "right", "overflow", "overflow-x", "overflow-y"];
  const snapshot = () => properties.map((name) => [styles.getPropertyValue(name), styles.getPropertyPriority(name)]);
  const before = snapshot();

  const release = lock();
  assert.equal(styles.getPropertyValue("position"), "fixed");
  assert.equal(styles.getPropertyValue("top"), "-700px");
  assert.equal(styles.getPropertyValue("overflow-y"), "hidden");
  release();
  assert.deepEqual(snapshot(), before);
  assert.deepEqual(calls, [[0, 700]]);
});

test("nested locks release only after the last overlay and cleanup is idempotent", () => {
  const { styles, calls, lock } = setup();
  const releaseFirst = lock();
  const releaseSecond = lock();
  releaseFirst();
  releaseFirst();
  assert.equal(styles.getPropertyValue("position"), "fixed");
  assert.deepEqual(calls, []);
  releaseSecond();
  releaseSecond();
  assert.equal(styles.getPropertyValue("position"), "");
  assert.deepEqual(calls, [[0, 700]]);
});

test("drawer restores the position captured before header expansion", () => {
  const { styles, calls, lock } = setup(1001);
  const release = lock(true, 700);
  assert.equal(styles.getPropertyValue("top"), "-1001px");
  release();
  assert.deepEqual(calls, [[0, 700]]);
});

test("negative Safari overscroll is clamped and closed overlays do nothing", () => {
  const { styles, calls, lock } = setup(-12);
  assert.equal(lock(false), undefined);
  assert.equal(styles.getPropertyValue("position"), "");
  const release = lock();
  assert.equal(styles.getPropertyValue("top"), "0px");
  release();
  assert.deepEqual(calls, [[0, 0]]);
});
