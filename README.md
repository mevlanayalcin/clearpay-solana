# ClearPay Solana

Everyday local-currency Solana checkout, fail-closed Solana Pay QR & Blinks payment requests, and a 1-tap plain-English token safety check powered by the CoinGecko API.

- **Live App:** https://clearpay.94-237-97-125.sslip.io
- **Demo Video (1m 15s HD):** https://www.loom.com/share/ec4eaaf3685f4f8aa19ce11eb4b9b895
- **Shareable Checkout Route:** `https://clearpay.94-237-97-125.sslip.io/pay?currency=eur&amount=45&label=Cafe+Sol+Lisboa&memo=Dinner+split`
- **Solana Actions / Blinks Endpoint:** `https://clearpay.94-237-97-125.sslip.io/api/actions/pay` (`/actions.json`)
- **Track:** Long Tail: a CoinGecko API Hackathon on Solana — *Consumer Apps*

## Built for People New to Crypto

Most wallets force newcomers to calculate exchange rates in their head, decode raw token decimals, and guess whether an unfamiliar token is safe. ClearPay replaces crypto terminology with clear local-currency pricing, fail-closed Blinks quotes, and traffic-light consumer checks:

1. **Pay in Local Currency (`Pay Someone`)**
   - Prices payments in 12 global currencies (`EUR`, `USD`, `GBP`, `TRY`, `CAD`, `AUD`, `CHF`, `JPY`, `MYR`, `PHP`, `INR`, `NGN`) via live CoinGecko `/simple/price` rates (failing closed with HTTP `503` if live rates are unavailable — zero hardcoded fallback rates).
   - Connects Phantom, Solflare, or Backpack via Solana Wallet Standard — or previews a Solana consumer wallet via CoinGecko `/onchain/wallets/{address}/balances?networks=solana`.
   - Quotes direct **SOL** transfers (clearly showing what the recipient receives in SOL, the live CoinGecko fiat equivalent, and the exact live Solana Mainnet fee quote via `getFeeForMessage`) alongside live **Jupiter Swap v1 ExactOut** reference quotes for USDC conversion previews.
   - Distinguishes **Mainnet Fee Preflight (Not Yet Paid)** (`getLatestBlockhash` + `getFeeForMessage`) from **Confirmed Transaction Receipt Verification** (`getSignatureStatus` on `/api/verify-tx` after an actual on-chain payment signature).

2. **Request Money, Group Bill Splitter & Fail-Closed Solana Blinks (`Request Payment & QR` / `Split a Bill`)**
   - Generates a live standards-compliant Solana Pay QR code (`solana:<recipient>?amount=...`), a direct shareable `/pay` checkout URL, and a live Solana Action/Blink v2.2 (`/api/actions/pay`) with `X-Action-Version: 2.2` and `X-Blockchain-Ids`.
   - **Fail-Closed Blink Safety:** Signable Blink transactions require an explicit valid Base58 `to` recipient, an explicit positive `amount`, and a server-issued **HMAC-signed quote (`lamports`, `expiresAt`, `quoteSig`)** binding exact integer lamports (never redirecting invalid/missing inputs to a default wallet or allowing unsigned/tampered POSTs). `POST` rejects missing/tampered quotes with HTTP `400`, expired quotes or `>2%` live FX rate drift with HTTP `409`, and builds a `SystemProgram.transfer` matching the preview to the exact lamport.
   - **Invoice-Matched Settlement Verification:** `/api/verify-tx` distinguishes read-only **Mainnet Fee Preflight** (`preflightOk: true, settled: false`) from confirmed settlement checks via `getParsedTransaction` matching expected recipient and minimum lamports (rejecting unrelated or underpaid confirmed signatures).
   - **Group Bill Splitter & 4-Language Mobile PWA (`EN` / `ES` / `TR` / `PT`):** Splits any local-currency tab across 2–8 friends with optional tip % and generates per-friend `/pay` links and QR codes.

3. **1-Tap Plain-English Token Safety Shield (`Check Coin Safety`)**
   - Queries CoinGecko `/onchain/networks/solana/tokens/{mint}/info`, `/top_holders`, and `/pools` and translates raw permissions into five human questions:
     - *Can the creator print unlimited new coins?*
     - *Can someone freeze your coins in your wallet?*
     - *Is ownership spread across many people?*
     - *Can you easily cash this back into dollars?*
     - *Does it have an established market track record?*
   - Delivers an immediate **Safe for Everyday Use** / **Use Caution** / **High Risk — Avoid** verdict, including a live button to test freshly launched high-risk Solana pools.

## Screenshots

![Local Currency Consumer Checkout](docs/screenshots/01-local-currency-checkout.png)
![Solana Mainnet Preflight & Receipt Card](docs/screenshots/02-mainnet-verified-receipt.png)
![Scannable Solana Pay QR & Blink Request](docs/screenshots/03-solana-pay-qr-blink.png)
![1-Tap Plain-English Coin Safety Shield](docs/screenshots/04-plain-english-safety-shield.png)
![Group Bill Splitter & Multilingual Consumer UI](docs/screenshots/05-group-bill-splitter.png)

## How CoinGecko API is Used

All CoinGecko API calls run strictly server-side (`COINGECKO_API_KEY` never leaves the server):
- `/simple/price` (12 fiat currencies: `EUR`, `USD`, `GBP`, `TRY`, `CAD`, `AUD`, `CHF`, `JPY`, `MYR`, `PHP`, `INR`, `NGN`) — Powers real-time local-currency checkout, Group Bill Splitting with tip %, and "Your Wallet in Plain Money" fiat balance badges.
- `/onchain/wallets/{address}/balances?networks=solana` — Reads connected or sample Solana wallets and highlights held coins covering the current bill.
- `/onchain/networks/solana/tokens/{mint}/info`, `/top_holders`, `/pools`, `/new_pools`, `/onchain/search/pools` — Translates contract authorities, holder concentration, market depth, and `gt_score` into the 5-question plain-English Coin Safety Shield.

## How Solana is Used

- **Connected Wallet Payments & Mainnet RPC Verification (`@solana/web3.js`, Wallet Standard):** Connected Phantom/Solflare/Backpack users can send real Solana Mainnet `SystemProgram.transfer` + `Memo` SOL payments verified via `getSignatureStatus` (`/api/verify-tx`) with clickable Solscan links, or run a clearly labeled read-only **Mainnet Fee Preflight** (`getLatestBlockhash` + `getFeeForMessage`) with multi-RPC failover and 5s timeout.
- **Jupiter Swap v1 ExactOut Reference Quotes:** Calculates indicative token amounts (`SOL`, `JitoSOL`, `JUP`, `BONK`, `WIF`) for USDC settlement preview in `/api/quote`.
- **Fail-Closed Solana Pay QR & Solana Actions / Blinks v2.2 (`/actions.json`, `/api/actions/pay`):** Direct SOL transfer Actions with pinned quotes, expiry checks, explicit recipient validation, and Actions-spec `{ message }` error payloads.

## Local Setup

```bash
cp .env.example .env.local
# Add your server-side COINGECKO_API_KEY in .env.local
pnpm install
pnpm verify:secrets
pnpm typecheck
pnpm test
pnpm dev
```

## Security, Boilerplate Disclosure & Attribution

- `COINGECKO_API_KEY` is kept strictly server-side inside Next.js Route Handlers; zero keys are exposed to the browser or committed to Git.
- *Shared boilerplate disclosure:* Built as an independent Consumer Apps entry for the Long Tail Hackathon; shares only lightweight Next.js/Tailwind/Wallet-Standard/secret-scan scaffolding with the author's other independent track repos.
- Live multi-currency pricing, wallet balances, token metadata, holder distribution, and pool liquidity data powered by the [CoinGecko API](https://www.coingecko.com/en/api).

## License

MIT — Built from scratch during Long Tail: a CoinGecko API Hackathon on Solana (Dec 1–15, 2026).
