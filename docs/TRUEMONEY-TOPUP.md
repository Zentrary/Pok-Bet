# TrueMoney Angpao top-up

## What this adds

- A second payment method on `/account/topup`: **TrueMoney Angpao**.
- The browser sends a voucher to `POST /api/topup/truemoney` once.
- The Next.js route calls a **self-hosted** [Namnarak/Truemoney-Angpao](https://github.com/Namnarak/Truemoney-Angpao) service.
- A successful `SUCCESS` response is credited atomically by Postgres:
  `tcg_topups` + `tcg_wallets` + `tcg_ledger` + notification + claim audit row.
- Duplicate vouchers are blocked by an HMAC fingerprint. The raw voucher is never stored or logged.
- Timeout / ambiguous responses become `unknown` claims. They are **not retried automatically**.

> This library calls `gift.truemoney.com` directly. It is not an official public
> TrueMoney merchant API and can break when TrueMoney changes its service.
> Review TrueMoney's terms before enabling it for real customers.

## 1. Database

Apply the migration:

```bash
supabase db push
```

or run `supabase/migrations/20261203000100_truemoney_angpao_topup.sql` in the
Supabase SQL editor. It was also applied to the connected production project
when the feature was implemented.

## 2. Self-host the Angpao service

Docker is the simplest option:

```bash
git clone https://github.com/Namnarak/Truemoney-Angpao.git
cd Truemoney-Angpao
cp .env.example .env
docker compose up -d --build
curl http://localhost:8000/health
```

The Next.js server must be able to reach this service. For a Vercel deployment,
`localhost` is the Vercel machine, not your computer. Use a private VPS/Docker
host with HTTPS and access controls, then set:

```env
TRUEMONEY_ANGPAO_API_URL=https://angpao.internal.example.com
```

**Do not expose an unauthenticated Angpao API to the public internet.** It has no
built-in API authentication. Put it on a private network or behind a gateway
that only your application can use. Never use a stranger's hosted endpoint for
real vouchers.

## 3. Environment variables

Copy `.env.example` to `.env.local` and fill in:

| Variable | Required | Purpose |
|---|---:|---|
| `NEXT_PUBLIC_SUPABASE_URL` | yes | Existing Supabase URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | Existing browser anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | Server-only atomic credit RPC |
| `TRUEMONEY_ANGPAO_API_URL` | yes | Base URL of the private Angpao service |
| `TRUEMONEY_ANGPAO_API_KEY` | yes | Shared secret sent as `X-API-Key` |
| `TRUEMONEY_RECEIVER_PHONE` | yes | Wallet receiving redeemed vouchers |
| `TRUEMONEY_VOUCHER_SECRET` | no | HMAC secret for voucher fingerprints |

Set the same values in Vercel → Project → Settings → Environment Variables.
Do not commit `.env.local`.

The receiving wallet is managed at **Admin → Settings → TrueMoney — receiver
phone** and stored in `tcg_settings`. Saving a non-empty value there overrides
the optional `TRUEMONEY_RECEIVER_PHONE` fallback without a redeploy. The value
is admin-only in Postgres; the route reads it with the server-side service role
and never exposes it to browser code.

## 4. Runtime flow

1. Authenticated customer submits an official voucher URL or bare code.
2. The route normalizes/validates it and reserves a claim row.
3. The route calls the Angpao service once with the server-side receiver phone.
4. `SUCCESS` + a valid amount → `tcg_angpao_complete_claim()` credits 1 THB = 1 point.
5. Explicit failure → claim is marked `failed`; no points are credited.
6. Timeout / invalid success payload / credit failure → claim is `unknown`; staff reconcile it.

## 5. Admin reconciliation

Open **Admin → Top-ups → TrueMoney Angpao**.

- `unknown` / `processing` claims appear in the default review queue.
- Check the merchant TrueMoney wallet first.
- If funds arrived: enter the verified amount and a note, then **Credit points**.
- If no funds arrived: enter a reason and **Close without credit**.

Never ask the customer to resubmit a voucher while its claim is `unknown`.

## 6. Verification checklist

- [ ] Invalid host (`https://example.com/?v=...`) is rejected.
- [ ] Bare voucher code and official URL both normalize correctly.
- [ ] Amount parser accepts `10`, `10.5`, `10.50`; rejects `0`, `10.005`, negative, `NaN`.
- [ ] Same voucher cannot create two claims.
- [ ] `SUCCESS` credits wallet, ledger, topup history and notification once.
- [ ] Replaying the same successful request returns `already_completed` without a second credit.
- [ ] Timeout leaves `unknown` and does not call the provider again.
- [ ] `CLAIM_OUTCOME_UNKNOWN` from the provider is not retried.
- [ ] Customer cannot call service-role RPCs directly.
- [ ] Admin can credit/close only after the staff check.
- [ ] PromptPay top-up and slip approval still work unchanged.