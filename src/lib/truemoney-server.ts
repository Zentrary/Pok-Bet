import { createHmac } from "node:crypto";
import {
  angpaoApiEndpoint,
  providerCode,
  providerMessage,
  providerSuccessAmount,
  type AngpaoProviderPayload,
} from "./truemoney";

export type AngpaoRedeemResult =
  | {
      kind: "success";
      amount: string;
      code: string;
      requestId: string;
    }
  | {
      kind: "failed" | "unknown";
      code: string;
      message: string;
      requestId: string;
    };

/** HMAC keeps a database leak from turning into a voucher guessing oracle. */
export function fingerprintVoucher(voucher: string, secret: string): string {
  return createHmac("sha256", secret).update(voucher, "utf8").digest("hex");
}

type RedeemOptions = {
  baseUrl: string;
  phone: string;
  voucher: string;
  requestId: string;
  apiKey?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
};

/**
 * Call the self-hosted Angpao service exactly once.
 *
 * There is deliberately no retry: a timeout can happen after TrueMoney has
 * accepted the redeem, so the caller must record an unknown outcome instead.
 */
export async function redeemAngpao(options: RedeemOptions): Promise<AngpaoRedeemResult> {
  const endpoint = angpaoApiEndpoint(options.baseUrl);
  if (!endpoint) {
    return {
      kind: "unknown",
      code: "CONFIG_ERROR",
      message: "TrueMoney service is not configured",
      requestId: options.requestId,
    };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 25_000);

  try {
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-Request-ID": options.requestId,
        ...(options.apiKey ? { "X-API-Key": options.apiKey } : {}),
      },
      body: JSON.stringify({ phone: options.phone, voucher_id: options.voucher }),
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
    });

    const responseRequestId = response.headers.get("x-request-id") || options.requestId;
    const contentLength = Number(response.headers.get("content-length") ?? 0);
    if (contentLength > 32_768) {
      return {
        kind: "unknown",
        code: "INVALID_PROVIDER_RESPONSE",
        message: "TrueMoney service returned an oversized response",
        requestId: responseRequestId,
      };
    }

    const raw = await response.text();
    if (raw.length > 32_768) {
      return {
        kind: "unknown",
        code: "INVALID_PROVIDER_RESPONSE",
        message: "TrueMoney service returned an oversized response",
        requestId: responseRequestId,
      };
    }

    let payload: AngpaoProviderPayload | null = null;
    try {
      payload = raw ? (JSON.parse(raw) as AngpaoProviderPayload) : null;
    } catch {
      payload = null;
    }

    if (!response.ok) {
      const code = providerCode(payload);
      return {
        kind: code === "CLAIM_OUTCOME_UNKNOWN" ? "unknown" : "failed",
        code,
        message: providerMessage(payload),
        requestId: responseRequestId,
      };
    }

    const amount = providerSuccessAmount(payload);
    if (amount) {
      return {
        kind: "success",
        amount,
        code: "SUCCESS",
        requestId: responseRequestId,
      };
    }

    // HTTP 200 without a valid success payload is ambiguous: the upstream may
    // already have moved the money. Never turn it into an automatic retry.
    if (!payload || payload.success === true) {
      return {
        kind: "unknown",
        code: payload?.success === true ? "INVALID_PROVIDER_AMOUNT" : "INVALID_PROVIDER_RESPONSE",
        message: "ไม่สามารถยืนยันยอดเงินจาก TrueMoney ได้ กรุณาตรวจสอบสถานะก่อนลองใหม่",
        requestId: responseRequestId,
      };
    }

    return {
      kind: "failed",
      code: providerCode(payload),
      message: providerMessage(payload),
      requestId: responseRequestId,
    };
  } catch {
    return {
      kind: "unknown",
      code: "CLAIM_OUTCOME_UNKNOWN",
      message: "ไม่สามารถยืนยันผลจาก TrueMoney ได้ กรุณาตรวจสอบสถานะก่อนลองใหม่",
      requestId: options.requestId,
    };
  } finally {
    clearTimeout(timer);
  }
}