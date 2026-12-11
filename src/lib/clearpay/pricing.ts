import { getCurrency, getPayToken, USDC_MINT, type PayToken } from "@/lib/clearpay/catalog";

export type PriceMatrix = Record<string, Record<string, number>>;

export interface PaymentQuote {
  localCurrency: string;
  localAmount: number;
  usdEquivalent: number;
  usdcReceiveAmount: number;
  payToken: PayToken;
  payTokenAmount: number;
  payTokenUnitPriceLocal: number;
  payTokenChange24hPct: number;
  jupiterRouteUsed: boolean;
  priceImpactPct: number;
  networkFeeUsd: number;
  estimatedSeconds: number;
  solanaPayUri: string;
  plainEnglishSummary: string;
}

export function buildSolanaPayUri(params: {
  recipient: string;
  amount: number;
  splTokenMint?: string;
  label?: string;
  message?: string;
}): string {
  const recipient = params.recipient.trim();
  const query = new URLSearchParams();
  query.set("amount", Number(params.amount.toFixed(6)).toString());
  if (params.splTokenMint) {
    query.set("spl-token", params.splTokenMint);
  }
  if (params.label?.trim()) {
    query.set("label", params.label.trim().slice(0, 60));
  }
  if (params.message?.trim()) {
    query.set("message", params.message.trim().slice(0, 90));
  }
  return `solana:${recipient}?${query.toString()}`;
}

export function computePaymentQuote(params: {
  localAmount: number;
  localCurrency: string;
  payTokenSymbol: string;
  recipient: string;
  label?: string;
  memo?: string;
  prices: PriceMatrix;
  jupiterOverride?: {
    inAmountUi: number;
    outUsdcUi: number;
    priceImpactPct: number;
  } | null;
}): PaymentQuote {
  const curr = getCurrency(params.localCurrency);
  const payToken = getPayToken(params.payTokenSymbol);
  const safeLocalAmount = Math.max(0.01, Number(params.localAmount) || 0.01);

  const usdcPrices = params.prices["usd-coin"] || {};
  const tokenPrices = params.prices[payToken.coingeckoId] || {};

  const usdcPerLocal = usdcPrices[curr.code] && usdcPrices[curr.code] > 0 ? usdcPrices[curr.code] : 1;
  const usdcPerUsd = usdcPrices["usd"] && usdcPrices["usd"] > 0 ? usdcPrices["usd"] : 1;
  const tokenPriceLocal =
    tokenPrices[curr.code] && tokenPrices[curr.code] > 0 ? tokenPrices[curr.code] : 1;
  const tokenChange24hPct = Number((tokenPrices["usd_24h_change"] ?? 0).toFixed(2));

  // How many USDC equal the requested local currency amount
  const usdcReceiveAmount = Number((safeLocalAmount / usdcPerLocal).toFixed(2));
  const usdEquivalent = Number((usdcReceiveAmount * usdcPerUsd).toFixed(2));

  let payTokenAmount: number;
  let jupiterRouteUsed = false;
  let priceImpactPct = 0;

  if (payToken.symbol === "USDC") {
    payTokenAmount = usdcReceiveAmount;
  } else if (params.jupiterOverride && params.jupiterOverride.inAmountUi > 0) {
    payTokenAmount = Number(params.jupiterOverride.inAmountUi.toFixed(payToken.decimals <= 5 ? 2 : 5));
    jupiterRouteUsed = true;
    priceImpactPct = Number(Math.abs(params.jupiterOverride.priceImpactPct).toFixed(3));
  } else {
    const raw = safeLocalAmount / tokenPriceLocal;
    payTokenAmount = Number(raw.toFixed(raw >= 100 ? 2 : raw >= 1 ? 4 : 6));
  }

  const solanaPayUri = buildSolanaPayUri({
    recipient: params.recipient,
    amount: payToken.isNativeSol ? payTokenAmount : payTokenAmount,
    splTokenMint: payToken.isNativeSol ? undefined : payToken.mint,
    label: params.label || "ClearPay Solana",
    message: params.memo || `Payment of ${curr.symbol}${safeLocalAmount.toFixed(curr.decimals)}`,
  });

  const formattedPay =
    payTokenAmount >= 1000
      ? payTokenAmount.toLocaleString("en-US", { maximumFractionDigits: 0 })
      : payTokenAmount.toLocaleString("en-US", { maximumFractionDigits: 4 });

  const plainEnglishSummary =
    payToken.symbol === "SOL"
      ? `You send ${formattedPay} SOL (${curr.symbol}${safeLocalAmount.toFixed(curr.decimals)}); recipient receives ${formattedPay} SOL (live CoinGecko spot rate; ~$${usdcReceiveAmount.toFixed(2)} USD ref).`
      : payToken.symbol === "USDC"
        ? `Reference quote: ${formattedPay} USDC (${curr.symbol}${safeLocalAmount.toFixed(curr.decimals)}). Direct Wallet Pay & Blink settle in equivalent SOL.`
        : `Reference swap quote: ~${formattedPay} ${payToken.symbol} (${curr.symbol}${safeLocalAmount.toFixed(curr.decimals)}, ~$${usdcReceiveAmount.toFixed(2)} USD ref via Jupiter ExactOut). Direct Wallet Pay & Blink settle in equivalent SOL.`;

  return {
    localCurrency: curr.code,
    localAmount: Number(safeLocalAmount.toFixed(curr.decimals)),
    usdEquivalent,
    usdcReceiveAmount,
    payToken,
    payTokenAmount,
    payTokenUnitPriceLocal: Number(tokenPriceLocal.toPrecision(5)),
    payTokenChange24hPct: tokenChange24hPct,
    jupiterRouteUsed,
    priceImpactPct,
    networkFeeUsd: 0.0008,
    estimatedSeconds: 1,
    solanaPayUri,
    plainEnglishSummary,
  };
}

export async function fetchJupiterExactOutQuote(params: {
  payToken: PayToken;
  targetUsdcAmount: number;
}): Promise<{ inAmountUi: number; outUsdcUi: number; priceImpactPct: number } | null> {
  if (params.payToken.mint === USDC_MINT) return null;
  const usdcAtomic = Math.max(10_000, Math.round(params.targetUsdcAmount * 1_000_000));

  try {
    // Use ExactOut so recipient gets the exact local-fiat USDC equivalent
    const url = `https://lite-api.jup.ag/swap/v1/quote?inputMint=${params.payToken.mint}&outputMint=${USDC_MINT}&amount=${usdcAtomic}&swapMode=ExactOut&slippageBps=50`;
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(6_000) });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      inAmount?: string;
      outAmount?: string;
      priceImpactPct?: string;
    };
    if (!json.inAmount) return null;
    const inAmountUi = Number(json.inAmount) / 10 ** params.payToken.decimals;
    const outUsdcUi = Number(json.outAmount || usdcAtomic) / 1_000_000;
    const priceImpactPct = Number(json.priceImpactPct || 0) * 100;
    if (!Number.isFinite(inAmountUi) || inAmountUi <= 0) return null;
    return { inAmountUi, outUsdcUi, priceImpactPct };
  } catch {
    return null;
  }
}
