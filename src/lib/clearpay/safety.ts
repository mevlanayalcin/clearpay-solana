export type SafetyVerdict = "SAFE" | "CAUTION" | "DANGER";

export interface SafetyCheckItem {
  id: string;
  question: string;
  plainAnswer: string;
  status: "PASS" | "WARN" | "FAIL";
  detail: string;
}

export interface TokenSafetyReport {
  mint: string;
  name: string;
  symbol: string;
  imageUrl: string | null;
  verdict: SafetyVerdict;
  headline: string;
  summary: string;
  safetyScore: number;
  checks: SafetyCheckItem[];
  totalLiquidityUsd: number;
  top10HolderPct: number;
  gtScore: number | null;
  checkedAtUtc: string;
}

export interface RawTokenSafetyInputs {
  mint: string;
  name: string;
  symbol: string;
  imageUrl?: string | null;
  mintAuthority?: string | null;
  freezeAuthority?: string | null;
  isHoneypot?: string | null;
  gtScore?: number | null;
  gtVerified?: boolean;
  topHoldersPctList: number[];
  totalLiquidityUsd: number;
}

export function evaluateConsumerSafety(input: RawTokenSafetyInputs): TokenSafetyReport {
  const checks: SafetyCheckItem[] = [];
  let score = 100;

  const isKnownStable = ["USDC", "USDT", "PYUSD", "EURC"].includes(input.symbol.toUpperCase());

  // 1. Mint authority check
  const mintOpen = (input.mintAuthority || "").toLowerCase() === "yes";
  if (mintOpen && !isKnownStable) {
    score -= 30;
    checks.push({
      id: "mint",
      question: "Can the creator print unlimited new coins?",
      plainAnswer: "Yes — supply is not locked",
      status: "FAIL",
      detail: "The token creator still controls minting and could dilute your balance at any time.",
    });
  } else if (mintOpen && isKnownStable) {
    checks.push({
      id: "mint",
      question: "Can the creator print unlimited new coins?",
      plainAnswer: "Regulated stablecoin issuer",
      status: "PASS",
      detail: "Regulated digital dollars mint and redeem coins against bank reserves.",
    });
  } else {
    checks.push({
      id: "mint",
      question: "Can the creator print unlimited new coins?",
      plainAnswer: "No — supply is permanently locked",
      status: "PASS",
      detail: "Nobody can unexpectedly print extra tokens to reduce what yours are worth.",
    });
  }

  // 2. Freeze authority check
  const freezeOpen = (input.freezeAuthority || "").toLowerCase() === "yes";
  if (freezeOpen && !isKnownStable) {
    score -= 25;
    checks.push({
      id: "freeze",
      question: "Can someone freeze your coins in your wallet?",
      plainAnswer: "Yes — freeze control is active",
      status: "FAIL",
      detail: "The creator retains permission to block transfers from your wallet.",
    });
  } else if (freezeOpen && isKnownStable) {
    checks.push({
      id: "freeze",
      question: "Can someone freeze your coins in your wallet?",
      plainAnswer: "Standard regulated compliance control",
      status: "WARN",
      detail: "Regulated stablecoins keep legal compliance freeze controls, similar to a bank account.",
    });
  } else {
    checks.push({
      id: "freeze",
      question: "Can someone freeze your coins in your wallet?",
      plainAnswer: "No — nobody can lock your balance",
      status: "PASS",
      detail: "Freeze permission is disabled on Solana; you keep full control of your coins.",
    });
  }

  // 3. Ownership concentration check
  const top10Pct = Number(
    input.topHoldersPctList.slice(0, 10).reduce((acc, p) => acc + (Number.isFinite(p) ? p : 0), 0).toFixed(1)
  );
  if (input.topHoldersPctList.length === 0) {
    score -= 10;
    checks.push({
      id: "holders",
      question: "Is ownership spread across many people?",
      plainAnswer: "Holder distribution still indexing",
      status: "WARN",
      detail: "Brand-new tokens often have limited holder history.",
    });
  } else if (top10Pct >= 75 && !isKnownStable) {
    score -= 25;
    checks.push({
      id: "holders",
      question: "Is ownership spread across many people?",
      plainAnswer: `Highly concentrated (top 10 hold ${top10Pct}%)`,
      status: "FAIL",
      detail: "A tiny handful of wallets control most of the supply and could crash the price.",
    });
  } else if (top10Pct >= 45 && !isKnownStable) {
    score -= 10;
    checks.push({
      id: "holders",
      question: "Is ownership spread across many people?",
      plainAnswer: `Moderately concentrated (top 10 hold ${top10Pct}%)`,
      status: "WARN",
      detail: "Includes exchange and liquidity vaults; check liquidity depth before large payments.",
    });
  } else {
    checks.push({
      id: "holders",
      question: "Is ownership spread across many people?",
      plainAnswer: `Widely distributed (top 10 hold ${top10Pct}%)`,
      status: "PASS",
      detail: "No single private wallet dominates supply.",
    });
  }

  // 4. Easy to cash out / liquidity depth
  const liq = Math.max(0, input.totalLiquidityUsd);
  const liqLabel =
    liq >= 1e6 ? `$${(liq / 1e6).toFixed(1)}M` : liq >= 1e3 ? `$${(liq / 1e3).toFixed(0)}K` : `$${liq.toFixed(0)}`;
  if (liq < 25_000) {
    score -= 30;
    checks.push({
      id: "liquidity",
      question: "Can you easily cash this back into dollars?",
      plainAnswer: `Hard to sell (only ${liqLabel} in active markets)`,
      status: "FAIL",
      detail: "Very thin trading depth means even a modest sale could lose a big chunk of value.",
    });
  } else if (liq < 250_000) {
    score -= 12;
    checks.push({
      id: "liquidity",
      question: "Can you easily cash this back into dollars?",
      plainAnswer: `Okay for small amounts (${liqLabel} in active markets)`,
      status: "WARN",
      detail: "Fine for small everyday transfers, but avoid holding large savings here.",
    });
  } else {
    checks.push({
      id: "liquidity",
      question: "Can you easily cash this back into dollars?",
      plainAnswer: `Yes — deep market (${liqLabel} ready to trade)`,
      status: "PASS",
      detail: "Active markets let you convert back to USDC or SOL smoothly with tiny price impact.",
    });
  }

  // 5. CoinGecko community / market health score
  const gtScore = typeof input.gtScore === "number" && Number.isFinite(input.gtScore) ? Number(input.gtScore.toFixed(1)) : null;
  if ((input.isHoneypot || "").toLowerCase() === "yes") {
    score = 5;
    checks.push({
      id: "track-record",
      question: "Does CoinGecko flag suspicious behavior?",
      plainAnswer: "Warning — honeypot trap detected",
      status: "FAIL",
      detail: "This token has been flagged as unsafe to sell. Do not accept or buy it.",
    });
  } else if (gtScore !== null && gtScore >= 60) {
    checks.push({
      id: "track-record",
      question: "Does it have an established market track record?",
      plainAnswer: `Strong track record (${gtScore}/100 health score)`,
      status: "PASS",
      detail: "Verified active market data and healthy trading history tracked by CoinGecko.",
    });
  } else if (gtScore !== null && gtScore >= 35) {
    score -= 10;
    checks.push({
      id: "track-record",
      question: "Does it have an established market track record?",
      plainAnswer: `Emerging token (${gtScore}/100 health score)`,
      status: "WARN",
      detail: "Younger market profile — keep amounts small until liquidity deepens.",
    });
  } else {
    score -= 20;
    checks.push({
      id: "track-record",
      question: "Does it have an established market track record?",
      plainAnswer: "Unproven or brand-new token",
      status: "FAIL",
      detail: "Very limited verified market history on CoinGecko.",
    });
  }

  const finalScore = Math.max(0, Math.min(100, score));
  const failCount = checks.filter((c) => c.status === "FAIL").length;

  let verdict: SafetyVerdict = "SAFE";
  let headline = `${input.name} (${input.symbol}) looks safe for everyday payments`;
  let summary = "Deep market liquidity, no surprise creator locks, and healthy CoinGecko tracking.";

  if (finalScore < 55 || failCount >= 2 || (input.isHoneypot || "").toLowerCase() === "yes") {
    verdict = "DANGER";
    headline = `Be careful — ${input.name} (${input.symbol}) failed major safety checks`;
    summary = "We recommend requesting USDC or SOL instead of accepting this token.";
  } else if (finalScore < 80 || failCount === 1) {
    verdict = "CAUTION";
    headline = `Use caution with ${input.name} (${input.symbol})`;
    summary = "Suitable for small amounts only; review the highlighted warning before paying or accepting.";
  }

  return {
    mint: input.mint,
    name: input.name,
    symbol: input.symbol,
    imageUrl: input.imageUrl ?? null,
    verdict,
    headline,
    summary,
    safetyScore: finalScore,
    checks,
    totalLiquidityUsd: Number(liq.toFixed(0)),
    top10HolderPct: top10Pct,
    gtScore,
    checkedAtUtc: new Date().toISOString(),
  };
}
