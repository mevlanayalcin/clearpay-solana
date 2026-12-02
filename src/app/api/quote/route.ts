import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { z } from "zod";
import { cgFetch } from "@/lib/coingecko/client";
import { getPayToken, PAY_TOKENS, SUPPORTED_CURRENCIES } from "@/lib/clearpay/catalog";
import {
  computePaymentQuote,
  fetchJupiterExactOutQuote,
  type PriceMatrix,
} from "@/lib/clearpay/pricing";
import { isValidSolanaAddress } from "@/lib/solana/tx";

export const dynamic = "force-dynamic";

const QuoteSchema = z.object({
  localAmount: z.coerce.number().positive().max(1_000_000),
  localCurrency: z.string().min(2).max(5).default("eur"),
  payToken: z.string().min(1).max(60).default("SOL"),
  recipient: z.string().min(32).max(50).default("2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm"),
  label: z.string().max(60).optional().default("ClearPay Solana"),
  memo: z.string().max(100).optional().default("Everyday Solana payment"),
});

export async function POST(req: NextRequest) {
  try {
    const parsed = QuoteSchema.parse(await req.json());
    if (!isValidSolanaAddress(parsed.recipient)) {
      return NextResponse.json({ error: "Please enter a valid Solana recipient address." }, { status: 400 });
    }

    const ids = PAY_TOKENS.map((t) => t.coingeckoId).join(",");
    const vs = SUPPORTED_CURRENCIES.map((c) => c.code).join(",");
    const { data: prices, fetchedAt } = await cgFetch<PriceMatrix>(
      `/simple/price?ids=${ids}&vs_currencies=${vs}&include_24hr_change=true`,
      { ttlMs: 20_000 }
    );

    const token = getPayToken(parsed.payToken);
    const prelim = computePaymentQuote({
      localAmount: parsed.localAmount,
      localCurrency: parsed.localCurrency,
      payTokenSymbol: token.symbol,
      recipient: parsed.recipient,
      label: parsed.label,
      memo: parsed.memo,
      prices,
    });

    const jupiterOverride = await fetchJupiterExactOutQuote({
      payToken: token,
      targetUsdcAmount: prelim.usdcReceiveAmount,
    });

    const quote = computePaymentQuote({
      localAmount: parsed.localAmount,
      localCurrency: parsed.localCurrency,
      payTokenSymbol: token.symbol,
      recipient: parsed.recipient,
      label: parsed.label,
      memo: parsed.memo,
      prices,
      jupiterOverride,
    });

    const qrSvg = await QRCode.toString(quote.solanaPayUri, {
      type: "svg",
      width: 240,
      margin: 1,
      color: { dark: "#0F172A", light: "#FFFFFF" },
    });

    return NextResponse.json({
      quote,
      qrSvg,
      fetchedAt,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not calculate payment quote" },
      { status: 400 }
    );
  }
}
