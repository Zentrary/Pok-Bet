import { getSupabaseAdmin, userIdFromBearer } from "@/lib/supabase-admin";
import { normalizeVoucher, angpaoApiEndpoint, resolveReceiverPhone } from "@/lib/truemoney";
import { fingerprintVoucher, redeemAngpao } from "@/lib/truemoney-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type BeginClaim = {
  ok?: boolean;
  already_completed?: boolean;
  claim_id?: string;
  amount_thb?: number | string;
  points?: number;
  topup_id?: string;
  code?: string;
  provider_code?: string;
};

type CreditClaim = {
  ok?: boolean;
  already_completed?: boolean;
  claim_id?: string;
  amount_thb?: number | string;
  points?: number;
  balance?: number;
  topup_id?: string;
};

function json(body: Record<string, unknown>, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function beginError(code: string | undefined, providerCode?: string): Response {
  switch (code) {
    case "TOPUP_RATE_LIMIT":
      return json(
        { ok: false, code, message: "ทำรายการบ่อยเกินไป กรุณาลองใหม่ภายหลัง" },
        429,
      );
    case "CLAIM_IN_PROGRESS":
      return json(
        { ok: false, code, message: "ซองนี้กำลังถูกตรวจสอบ กรุณารอสักครู่" },
        409,
      );
    case "CLAIM_OUTCOME_UNKNOWN":
      return json(
        {
          ok: false,
          code,
          message: "รายการก่อนหน้ายังยืนยันผลไม่ได้ กรุณาตรวจสอบสถานะหรือติดต่อแอดมิน",
        },
        202,
      );
    case "VOUCHER_UNAVAILABLE":
      return json(
        { ok: false, code, message: "ซองนี้ถูกใช้ไปแล้วหรือไม่สามารถใช้งานได้" },
        409,
      );
    case "VOUCHER_NOT_ACCEPTED":
      return json(
        {
          ok: false,
          code: providerCode || code,
          message: "ซองนี้ไม่ผ่านการตรวจสอบ กรุณาตรวจสอบลิงก์หรือติดต่อแอดมิน",
        },
        400,
      );
    default:
      return json(
        { ok: false, code: code || "CLAIM_FAILED", message: "ไม่สามารถเริ่มรายการเติมเงินได้" },
        400,
      );
  }
}

function providerFailureStatus(code: string): number {
  if (code === "RATE_LIMITED") return 429;
  if (code === "EXTERNAL_SERVER_ERROR") return 502;
  return 400;
}

export async function POST(request: Request): Promise<Response> {
  let claimId: string | null = null;
  let upstreamAttempted = false;

  try {
    const authorization = request.headers.get("authorization") ?? "";
    const bearer = /^Bearer\s+(.+)$/i.exec(authorization);
    const token = bearer?.[1]?.trim() ?? "";
    if (!token || token.length > 8192) {
      return json({ ok: false, code: "AUTH_REQUIRED", message: "กรุณาเข้าสู่ระบบ" }, 401);
    }

    const userId = await userIdFromBearer(token);
    if (!userId) {
      return json({ ok: false, code: "AUTH_REQUIRED", message: "กรุณาเข้าสู่ระบบ" }, 401);
    }

    const raw = await request.text();
    if (raw.length > 4096) {
      return json({ ok: false, code: "PAYLOAD_TOO_LARGE", message: "ข้อมูลมีขนาดใหญ่เกินไป" }, 413);
    }

    let body: unknown;
    try {
      body = raw ? JSON.parse(raw) : null;
    } catch {
      return json({ ok: false, code: "INVALID_JSON", message: "รูปแบบข้อมูลไม่ถูกต้อง" }, 400);
    }

    const voucher = normalizeVoucher(
      body && typeof body === "object" ? (body as { voucher?: unknown }).voucher : null,
    );
    if (!voucher) {
      return json(
        {
          ok: false,
          code: "INVALID_VOUCHER",
          message: "กรุณาวางลิงก์ซองจาก gift.truemoney.com หรือโค้ดซองที่ถูกต้อง",
        },
        400,
      );
    }

    const baseUrl = process.env.TRUEMONEY_ANGPAO_API_URL?.trim() ?? "";
    const apiKey = process.env.TRUEMONEY_ANGPAO_API_KEY?.trim() ?? "";
    if (!angpaoApiEndpoint(baseUrl) || apiKey.length < 32) {
      return json(
        {
          ok: false,
          code: "TOPUP_NOT_CONFIGURED",
          message: "ระบบเติมเงิน TrueMoney ยังไม่พร้อมใช้งาน",
        },
        503,
      );
    }

    const admin = getSupabaseAdmin();
    // The merchant wallet is editable in Admin → Settings. The env value is
    // only a deployment fallback and is never exposed to browser code.
    const { data: phoneSetting } = await admin
      .from("tcg_settings")
      .select("value")
      .eq("key", "truemoney_receiver_phone")
      .maybeSingle();
    const phone = resolveReceiverPhone(
      phoneSetting?.value,
      process.env.TRUEMONEY_RECEIVER_PHONE,
    );
    if (!phone) {
      return json(
        {
          ok: false,
          code: "TOPUP_NOT_CONFIGURED",
          message: "ยังไม่ได้ตั้งเบอร์รับเงิน TrueMoney ในหลังบ้าน",
        },
        503,
      );
    }

    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
    const configuredSecret = process.env.TRUEMONEY_VOUCHER_SECRET?.trim() ?? "";
    const fingerprintSecret = configuredSecret.length >= 16 ? configuredSecret : serviceKey;
    const fingerprint = fingerprintVoucher(voucher, fingerprintSecret);
    const { data: beginData, error: beginErrorResult } = await admin.rpc(
      "tcg_angpao_begin_claim",
      { p_user: userId, p_fingerprint: fingerprint },
    );

    if (beginErrorResult) {
      const message = beginErrorResult.message || "";
      if (message.includes("ACCOUNT_SUSPENDED")) {
        return json(
          { ok: false, code: "ACCOUNT_SUSPENDED", message: "บัญชีนี้ถูกระงับการใช้งาน" },
          403,
        );
      }
      console.error("truemoney begin claim failed:", message);
      return json(
        { ok: false, code: "CLAIM_START_FAILED", message: "ไม่สามารถเริ่มรายการเติมเงินได้" },
        500,
      );
    }

    const begin = beginData as BeginClaim | null;
    if (!begin?.ok) {
      return beginError(begin?.code, begin?.provider_code);
    }

    if (begin.already_completed && begin.claim_id) {
      return json({
        ok: true,
        already_completed: true,
        claim_id: begin.claim_id,
        topup_id: begin.topup_id ?? null,
        amount_thb: Number(begin.amount_thb ?? 0),
        points: Number(begin.points ?? 0),
      });
    }

    if (!begin.claim_id) {
      return json(
        { ok: false, code: "CLAIM_START_FAILED", message: "ไม่สามารถเริ่มรายการเติมเงินได้" },
        500,
      );
    }

    claimId = begin.claim_id;
    upstreamAttempted = true;
    const result = await redeemAngpao({
      baseUrl,
      phone,
      voucher,
      requestId: claimId,
      apiKey,
    });

    if (result.kind === "success") {
      const { data: creditData, error: creditError } = await admin.rpc(
        "tcg_angpao_complete_claim",
        {
          p_claim_id: claimId,
          p_amount: result.amount,
          p_provider_code: result.code,
          p_provider_request_id: result.requestId,
        },
      );

      const credit = creditData as CreditClaim | null;
      if (creditError || !credit?.ok) {
        // The voucher may already be redeemed. Keep the claim visible for a
        // human to reconcile; never ask the customer to submit it again.
        await admin.rpc("tcg_angpao_mark_claim", {
          p_claim_id: claimId,
          p_status: "unknown",
          p_provider_code: "CREDIT_FAILED",
          p_provider_message: "TrueMoney redeem succeeded but wallet credit needs review",
          p_provider_request_id: result.requestId,
        });
        console.error(
          "truemoney wallet credit failed:",
          creditError?.message ?? "empty credit response",
        );
        return json(
          {
            ok: false,
            code: "CREDIT_PENDING",
            claim_id: claimId,
            message: "รับซองแล้ว กำลังตรวจสอบการเพิ่มพอยต์ กรุณาอย่าส่งซองซ้ำ",
          },
          202,
        );
      }

      return json({
        ok: true,
        claim_id: claimId,
        topup_id: credit.topup_id ?? null,
        amount_thb: Number(credit.amount_thb ?? result.amount),
        points: Number(credit.points ?? 0),
        balance: Number(credit.balance ?? 0),
      });
    }

    await admin.rpc("tcg_angpao_mark_claim", {
      p_claim_id: claimId,
      p_status: result.kind,
      p_provider_code: result.code,
      p_provider_message: result.message,
      p_provider_request_id: result.requestId,
    });

    if (result.kind === "unknown") {
      return json(
        {
          ok: false,
          code: result.code,
          claim_id: claimId,
          message: result.message,
        },
        202,
      );
    }

    return json(
      {
        ok: false,
        code: result.code,
        claim_id: claimId,
        message: result.message,
      },
      providerFailureStatus(result.code),
    );
  } catch (error) {
    if (claimId && upstreamAttempted) {
      try {
        await getSupabaseAdmin().rpc("tcg_angpao_mark_claim", {
          p_claim_id: claimId,
          p_status: "unknown",
          p_provider_code: "ROUTE_ERROR",
          p_provider_message: "Route stopped after the redeem request was sent",
          p_provider_request_id: claimId,
        });
      } catch {
        // The original error is the useful one; the claim remains auditable.
      }
    }

    console.error(
      "truemoney topup route failed:",
      error instanceof Error ? error.message : "unknown error",
    );

    if (claimId && upstreamAttempted) {
      return json(
        {
          ok: false,
          code: "CLAIM_OUTCOME_UNKNOWN",
          claim_id: claimId,
          message: "ไม่สามารถยืนยันผลจาก TrueMoney ได้ กรุณาตรวจสอบสถานะก่อนลองใหม่",
        },
        202,
      );
    }

    return json(
      { ok: false, code: "INTERNAL_ERROR", message: "ระบบเติมเงินขัดข้องชั่วคราว" },
      500,
    );
  }
}