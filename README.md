# ClearPay Solana

Everyday local-currency Solana checkout, scannable Solana Pay QR & Blinks payment requests, and a 1-tap plain-English token safety check powered by the CoinGecko API.

- **Live App:** https://clearpay.213-182-213-210.sslip.io
- **Demo Video (1m 34s HD):** https://www.loom.com/share/8e827115766740beb35f2a80ae8e462a
- **Shareable Checkout Route:** `https://clearpay.213-182-213-210.sslip.io/pay?currency=eur&amount=45&label=Cafe+Sol+Lisboa&memo=Dinner+split`
- **Solana Actions / Blinks Endpoint:** `https://clearpay.213-182-213-210.sslip.io/api/actions/pay` (`/actions.json`)
- **Track:** Long Tail: a CoinGecko API Hackathon on Solana — *Consumer Apps*

## Built for People New to Crypto

Most wallets force newcomers to calculate exchange rates in their head, decode raw token decimals, and guess whether an unfamiliar token is safe. ClearPay replaces crypto terminology with clear local-currency receipts and traffic-light consumer checks:

1. **Pay in Local Currency With Any Liquid Coin (`Pay Someone`)**
   - Prices payments in 12 global currencies (`EUR`, `USD`, `GBP`, `TRY`, `CAD`, `AUD`, `CHF`, `JPY`, `MYR`, `PHP`, `INR`, `NGN`) via live CoinGecko `/simple/price` rates.
   - Connects Phantom, Solflare, or Backpack via Solana Wallet Standard — or previews a real Solana consumer wallet via CoinGecko `/onchain/wallets/{address}/balances?networks=solana`.
   - Quotes exact payment amounts via live Jupiter Swap v1 ExactOut + CoinGecko rates so the sender sees one plain sentence (what they pay in local money, how many steady USDC dollars the recipient receives, and exact Solana Mainnet fees under 1 cent via live RPC `getFeeForMessage`).

2. **Request Money & Scannable QR (`Request Payment & QR`)**
   - Generates a live standards-compliant Solana Pay QR code (`solana:<recipient>?amount=...&spl-token=...&label=...&message=...`), a direct shareable `/pay` checkout URL, and a live Solana Action/Blink (`/api/actions/pay`).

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
![Solana Mainnet Verified Receipt](docs/screenshots/02-mainnet-verified-receipt.png)
![Scannable Solana Pay QR & Blink Request](docs/screenshots/03-solana-pay-qr-blink.png)
![1-Tap Plain-English Coin Safety Shield](docs/screenshots/04-plain-english-safety-shield.png)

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

## Security & Attribution

- `COINGECKO_API_KEY` is kept strictly server-side inside Next.js Route Handlers; zero keys are exposed to the browser or committed to Git.
- Live multi-currency pricing, wallet balances, token metadata, holder distribution, and pool liquidity data powered by the [CoinGecko API](https://www.coingecko.com/en/api).

## License

MIT

## Group Bill Splitter, 4-Language UI, PWA & Clean PNG Receipts (v2 Upgrade)

- **Group Bill Splitter (`Split a Bill`):** Splits any local-currency tab across 2–8 friends with optional tip % using live CoinGecko FX rates and generates individual 1-tap `/pay` links and Solana Pay QR codes per friend.
- **4-Language Instant UI (`EN` / `ES` / `TR` / `PT`) & Installable Mobile PWA (`/manifest.json`, `/icon.svg`, `/icon.png`):** Full Solana Actions v2.2 Blink headers (`X-Action-Version: 2.2`, `X-Blockchain-Ids`) and 1-tap clean PNG digital receipt export after Mainnet verification.
- **8/8 Vitest unit tests** passing (`0` secrets, `0` E2E errors).

![Group Bill Splitter & Multilingual Consumer UI](docs/screenshots/05-group-bill-splitter.png)

## How CoinGecko API is Used

All CoinGecko API calls run strictly server-side (`COINGECKO_API_KEY` never leaves the server) to eliminate crypto math and jargon for everyday users:
- `/simple/price` (12 fiat currencies: `EUR`, `USD`, `GBP`, `TRY`, `CAD`, `AUD`, `CHF`, `JPY`, `MYR`, `PHP`, `INR`, `NGN`) — Powers real-time local-currency checkout, Group Bill Splitting with tip %, and "Your Wallet in Plain Money" local-fiat balance badges.
- `/onchain/wallets/{address}/balances?networks=solana` — Reads connected or sample Solana wallets and automatically highlights which held coins cover the current bill.
- `/onchain/networks/solana/tokens/{mint}/info`, `/top_holders`, `/pools`, `/new_pools`, `/onchain/search/pools` — Translates contract authorities, holder concentration, market depth, and `gt_score` into the 1-tap 5-question plain-English Coin Safety Shield (including a 1-click live high-risk newly-launched coin tester).

## How Solana is Used

- **1-Tap Connected Wallet Payments & Mainnet RPC Verification (`@solana/web3.js`, Wallet Standard):** Connected Phantom/Solflare/Backpack users can send real Solana Mainnet `SystemProgram.transfer` + `Memo` payments with clickable Solscan receipts, or run a free live Mainnet `getLatestBlockhash` + `getFeeForMessage` verification (`<$0.01`) and download a clean PNG receipt.
- **Jupiter Swap v1 ExactOut Quotes:** Calculates exact token amounts (`SOL`, `JitoSOL`, `JUP`, `BONK`, `WIF`) needed to settle exact steady `USDC` equal to the local fiat invoice.
- **Solana Pay QR & Solana Actions / Blinks v2.2 (`/actions.json`, `/api/actions/pay`):** Generates scannable standards-compliant `solana:` QR codes, direct `/pay` checkout links, and Blink actions with `X-Action-Version: 2.2` and `X-Blockchain-Ids` headers.

*Built from scratch during Long Tail: a CoinGecko API Hackathon on Solana (Dec 1–15, 2026). Data provided by [CoinGecko API](https://www.coingecko.com/en/api).*
