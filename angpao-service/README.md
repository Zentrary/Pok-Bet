# PokBet Angpao service

Private TrueMoney Angpao gateway used by the PokBet top-up route.

Derived from [Namnarak/Truemoney-Angpao](https://github.com/Namnarak/Truemoney-Angpao) (MIT).
The claim endpoint requires `X-API-Key`; `/health` is the only public endpoint.

## Vercel

- Root directory: `angpao-service`
- Framework preset: FastAPI
- Required environment variable: `ANGPAO_API_KEY`
- Optional: `TM_TRANSPORT=auto`, `TM_TIMEOUT=20`, `TM_CURL_IMPERSONATE=chrome`

The main PokBet project must use the same key as `TRUEMONEY_ANGPAO_API_KEY` and
point `TRUEMONEY_ANGPAO_API_URL` at this service's origin. Do not expose either
key through `NEXT_PUBLIC_` variables.