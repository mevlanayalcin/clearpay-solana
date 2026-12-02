import { NextResponse } from "next/server";
import { cgFetch } from "@/lib/coingecko/client";
import { PAY_TOKENS, SUPPORTED_CURRENCIES } from "@/lib/clearpay/catalog";
import type { PriceMatrix } from "@/lib/clearpay/pricing";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const ids = PAY_TOKENS.map((t) => t.coingeckoId).join(",");
    const vs = SUPPORTED_CURRENCIES.map((c) => c.code).join(",");
    const { data, fetchedAt, cached } = await cgFetch<PriceMatrix>(
      `/simple/price?ids=${ids}&vs_currencies=${vs}&include_24hr_change=true`,
      { ttlMs: 25_000 }
    );
    return NextResponse.json({
      prices: data,
      currencies: SUPPORTED_CURRENCIES,
      tokens: PAY_TOKENS,
      fetchedAt,
      cached,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load exchange rates" },
      { status: 500 }
    );
  }
}
