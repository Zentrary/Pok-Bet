import test from "node:test";
import assert from "node:assert/strict";
import { fingerprintVoucher, redeemAngpao } from "../src/lib/truemoney-server";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "X-Request-ID": "provider-req-1" },
  });
}

test("voucher fingerprints are deterministic HMAC-SHA256 values", () => {
  const a = fingerprintVoucher("abc123", "test-secret");
  const b = fingerprintVoucher("abc123", "test-secret");
  const c = fingerprintVoucher("abc124", "test-secret");
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test("successful provider response is parsed once and returns the verified amount", async () => {
  let calls = 0;
  const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    calls += 1;
    assert.equal(init?.method, "POST");
    assert.equal(
      (init?.headers as Record<string, string>)["X-API-Key"],
      "test-api-key",
    );
    assert.deepEqual(JSON.parse(String(init?.body)), {
      phone: "0812345678",
      voucher_id: "abc123",
    });
    return jsonResponse({ success: true, code: "SUCCESS", data: { amount: "25.50" } });
  }) as typeof fetch;

  const result = await redeemAngpao({
    baseUrl: "http://localhost:8000",
    phone: "0812345678",
    voucher: "abc123",
    requestId: "claim-1",
    apiKey: "test-api-key",
    fetchImpl,
  });

  assert.equal(calls, 1);
  assert.deepEqual(result, {
    kind: "success",
    amount: "25.50",
    code: "SUCCESS",
    requestId: "provider-req-1",
  });
});

test("explicit provider failure is not retried", async () => {
  let calls = 0;
  const fetchImpl = (async () => {
    calls += 1;
    return jsonResponse(
      { success: false, code: "VOUCHER_EXPIRED", message: "ลิงค์ซองของขวัญหมดอายุ" },
      400,
    );
  }) as typeof fetch;

  const result = await redeemAngpao({
    baseUrl: "http://localhost:8000",
    phone: "0812345678",
    voucher: "expired",
    requestId: "claim-2",
    fetchImpl,
  });

  assert.equal(calls, 1);
  assert.equal(result.kind, "failed");
  assert.equal(result.code, "VOUCHER_EXPIRED");
});

test("transport failure is ambiguous and is not retried", async () => {
  let calls = 0;
  const fetchImpl = (async () => {
    calls += 1;
    throw new Error("socket timeout");
  }) as typeof fetch;

  const result = await redeemAngpao({
    baseUrl: "http://localhost:8000",
    phone: "0812345678",
    voucher: "abc123",
    requestId: "claim-3",
    fetchImpl,
  });

  assert.equal(calls, 1);
  assert.equal(result.kind, "unknown");
  assert.equal(result.code, "CLAIM_OUTCOME_UNKNOWN");
});

test("HTTP 200 with an invalid success amount is treated as unknown", async () => {
  const fetchImpl = (async () =>
    jsonResponse({ success: true, code: "SUCCESS", data: { amount: "10.005" } })) as typeof fetch;

  const result = await redeemAngpao({
    baseUrl: "http://localhost:8000",
    phone: "0812345678",
    voucher: "abc123",
    requestId: "claim-4",
    fetchImpl,
  });

  assert.equal(result.kind, "unknown");
  assert.equal(result.code, "INVALID_PROVIDER_AMOUNT");
});

test("CLAIM_OUTCOME_UNKNOWN from the provider stays unknown", async () => {
  const fetchImpl = (async () =>
    jsonResponse(
      { success: false, code: "CLAIM_OUTCOME_UNKNOWN", message: "unknown" },
      502,
    )) as typeof fetch;

  const result = await redeemAngpao({
    baseUrl: "http://localhost:8000",
    phone: "0812345678",
    voucher: "abc123",
    requestId: "claim-5",
    fetchImpl,
  });

  assert.equal(result.kind, "unknown");
  assert.equal(result.code, "CLAIM_OUTCOME_UNKNOWN");
});