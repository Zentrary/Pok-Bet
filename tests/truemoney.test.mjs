import test from "node:test";
import assert from "node:assert/strict";
import {
  angpaoApiEndpoint,
  normalizeVoucher,
  parseBahtAmount,
  providerSuccessAmount,
  resolveReceiverPhone,
} from "../src/lib/truemoney.ts";

test("voucher normalization accepts only the official gift host", () => {
  assert.equal(
    normalizeVoucher("https://gift.truemoney.com/campaign/?v=abc123xyz"),
    "abc123xyz",
  );
  assert.equal(
    normalizeVoucher("https://www.gift.truemoney.com/campaign/?v=abc123xyz"),
    "abc123xyz",
  );
  assert.equal(normalizeVoucher("abc123xyz"), "abc123xyz");
  assert.equal(normalizeVoucher("  abc123xyz  "), "abc123xyz");
});

test("voucher normalization rejects lookalike hosts and malformed input", () => {
  assert.equal(normalizeVoucher("https://example.com/?v=abc123"), null);
  assert.equal(normalizeVoucher("https://gift.truemoney.com.evil.test/?v=abc123"), null);
  assert.equal(normalizeVoucher("https://gift.truemoney.com/campaign/"), null);
  assert.equal(normalizeVoucher("https://gift.truemoney.com/campaign/?v=a/b"), null);
  assert.equal(normalizeVoucher("https://gift.truemoney.com/campaign/?v="), null);
  assert.equal(normalizeVoucher(""), null);
  assert.equal(normalizeVoucher(null), null);
  assert.equal(normalizeVoucher("x".repeat(257)), null);
});

test("amount parser canonicalizes decimal baht without float arithmetic", () => {
  assert.equal(parseBahtAmount("10"), "10.00");
  assert.equal(parseBahtAmount("10.5"), "10.50");
  assert.equal(parseBahtAmount("10.50"), "10.50");
  assert.equal(parseBahtAmount("0.01"), "0.01");
  assert.equal(parseBahtAmount(100), "100.00");
});

test("amount parser rejects zero, negatives, excess precision and absurd values", () => {
  for (const value of ["0", "0.00", "-1", "10.005", "01.00", "1,000", "", "abc", "1000000.01", NaN, Infinity, null]) {
    assert.equal(parseBahtAmount(value), null, `expected ${String(value)} to be rejected`);
  }
});

test("Angpao endpoint builder allows only plain HTTP(S) base URLs", () => {
  assert.equal(angpaoApiEndpoint("http://localhost:8000"), "http://localhost:8000/api");
  assert.equal(angpaoApiEndpoint("https://angpao.example.com/"), "https://angpao.example.com/api");
  assert.equal(angpaoApiEndpoint("https://angpao.example.com/base/"), "https://angpao.example.com/base/api");
  assert.equal(angpaoApiEndpoint("file:///etc/passwd"), null);
  assert.equal(angpaoApiEndpoint("https://user:pass@example.com"), null);
  assert.equal(angpaoApiEndpoint("https://example.com?x=1"), null);
});

test("provider success requires SUCCESS and a valid amount", () => {
  assert.equal(
    providerSuccessAmount({ success: true, code: "SUCCESS", data: { amount: "25.50" } }),
    "25.50",
  );
  assert.equal(
    providerSuccessAmount({ success: true, code: "SUCCESS", data: { amount: "0.00" } }),
    null,
  );
  assert.equal(
    providerSuccessAmount({ success: true, code: "SUCCESS", data: { amount: "10.005" } }),
    null,
  );
  assert.equal(
    providerSuccessAmount({ success: true, code: "OTHER", data: { amount: "10.00" } }),
    null,
  );
  assert.equal(
    providerSuccessAmount({ success: false, code: "SUCCESS", data: { amount: "10.00" } }),
    null,
  );
});

test("receiver phone prefers the admin setting and supports an env fallback", () => {
  assert.equal(resolveReceiverPhone("0812345678", "0899999999"), "0812345678");
  assert.equal(resolveReceiverPhone("", "0899999999"), "0899999999");
  assert.equal(resolveReceiverPhone(null, "0899999999"), "0899999999");
  assert.equal(resolveReceiverPhone("081234567", "0899999999"), null);
  assert.equal(resolveReceiverPhone("0812345678", "not-a-phone"), "0812345678");
  assert.equal(resolveReceiverPhone("", ""), null);
});
