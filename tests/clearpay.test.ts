import { describe, expect, it } from "vitest";
import { buildSolanaPayUri, computePaymentQuote } from "../src/lib/clearpay/pricing";
import { evaluateConsumerSafety } from "../src/lib/clearpay/safety";
import { formatFiat, SUPPORTED_CURRENCIES } from "../src/lib/clearpay/catalog";

const SAMPLE_PRICES = {
  "usd-coin": { usd: 1, eur: 0.92, try: 34.5, gbp: 0.79, usd_24h_change: 0.01 },
  solana: { usd: 75, eur: 69, try: 2587.5, gbp: 59.25, usd_24h_change: 2.4 },
  bonk: { usd: 0.00002, eur: 0.0000184, try: 0.00069, usd_24h_change: -1.5 },
};

describe("ClearPay Solana consumer pricing & safety", () => {
  it("supports 12 global local currencies with clean formatting", () => {
    expect(SUPPORTED_CURRENCIES.length).toBe(12);
    expect(formatFiat(45, "eur")).toBe("€45.00");
    expect(formatFiat(1500, "jpy")).toBe("¥1,500");
    expect(formatFiat(850, "try")).toBe("₺850.00");
  });

  it("converts local EUR checkout into exact USDC settlement and SOL pay amount", () => {
    const quote = computePaymentQuote({
      localAmount: 46,
      localCurrency: "eur",
      payTokenSymbol: "SOL",
      recipient: "2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm",
      label: "Lisbon Cafe",
      memo: "Coffee & Pastries",
      prices: SAMPLE_PRICES,
    });
    expect(quote.usdcReceiveAmount).toBe(50);
    expect(quote.payTokenAmount).toBeCloseTo(46 / 69, 3);
    expect(quote.solanaPayUri).toContain("solana:2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm?");
    expect(quote.plainEnglishSummary).toContain("€46.00");
    expect(quote.plainEnglishSummary).toContain("$50.00 USDC");
  });

  it("uses live Jupiter ExactOut quote override when available", () => {
    const quote = computePaymentQuote({
      localAmount: 46,
      localCurrency: "eur",
      payTokenSymbol: "SOL",
      recipient: "2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm",
      prices: SAMPLE_PRICES,
      jupiterOverride: { inAmountUi: 0.6712, outUsdcUi: 50, priceImpactPct: 0.02 },
    });
    expect(quote.jupiterRouteUsed).toBe(true);
    expect(quote.payTokenAmount).toBe(0.6712);
    expect(quote.priceImpactPct).toBe(0.02);
  });

  it("builds standards-compliant Solana Pay URIs", () => {
    const uri = buildSolanaPayUri({
      recipient: "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg",
      amount: 12.5,
      splTokenMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      label: "Bakery",
      message: "Order #42",
    });
    expect(uri).toContain("solana:vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg?");
    expect(uri).toContain("amount=12.5");
    expect(uri).toContain("spl-token=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
  });

  it("classifies healthy liquid tokens as SAFE and risky unlocked thin tokens as DANGER", () => {
    const safe = evaluateConsumerSafety({
      mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
      name: "Bonk",
      symbol: "BONK",
      mintAuthority: "no",
      freezeAuthority: "no",
      isHoneypot: "no",
      gtScore: 72,
      topHoldersPctList: [10, 8, 5, 4, 3, 2, 2, 2, 1, 1],
      totalLiquidityUsd: 4_500_000,
    });
    expect(safe.verdict).toBe("SAFE");
    expect(safe.safetyScore).toBeGreaterThanOrEqual(85);

    const danger = evaluateConsumerSafety({
      mint: "RiskyMint1111111111111111111111111111111111",
      name: "RugCoin",
      symbol: "RUG",
      mintAuthority: "yes",
      freezeAuthority: "yes",
      isHoneypot: "no",
      gtScore: 18,
      topHoldersPctList: [45, 25, 15, 5],
      totalLiquidityUsd: 1_800,
    });
    expect(danger.verdict).toBe("DANGER");
    expect(danger.checks.filter((c) => c.status === "FAIL").length).toBeGreaterThanOrEqual(4);
  });
});

import { computeBillSplit, I18N_COPY } from "../src/lib/clearpay/split";

describe("ClearPay Group Bill Splitter & Global Multi-Language UI", () => {
  it("splits local currency bill with tip accurately into USDC and SOL per person", () => {
    const res = computeBillSplit({
      subtotalLocal: 100,
      tipPct: 10,
      names: ["Alex", "Maya", "Sam", "Deniz"],
      usdcPerLocal: 0.92,
      solPerLocal: 69,
    });
    expect(res.totalWithTipLocal).toBe(110);
    expect(res.perPersonLocal).toBe(27.5);
    expect(res.participants).toHaveLength(4);
    expect(res.perPersonUsdc).toBeCloseTo(29.89, 1);
  });

  it("provides localized consumer copy across EN, ES, TR, and PT", () => {
    expect(Object.keys(I18N_COPY)).toEqual(["en", "es", "tr", "pt"]);
    expect(I18N_COPY.tr.tabSplit).toContain("Hesap");
  });
});

describe("ClearPay Bill Split edge-case guards", () => {
  it("pads <2 participants cleanly so count and participants.length always match", () => {
    const res = computeBillSplit({
      subtotalLocal: 60,
      tipPct: 0,
      names: ["OnlyOne"],
      usdcPerLocal: 1,
      solPerLocal: 72,
    });
    expect(res.participants).toHaveLength(2);
    expect(res.perPersonLocal).toBe(30);
  });
});
