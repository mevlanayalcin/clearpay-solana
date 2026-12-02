import { NextRequest, NextResponse } from "next/server";
import { cgFetch } from "@/lib/coingecko/client";
import { isValidSolanaAddress } from "@/lib/solana/tx";

export const dynamic = "force-dynamic";

interface RawWalletResp {
  data?: {
    attributes?: {
      total_value_usd?: string;
      balances?: Array<{
        address?: string;
        token_address?: string;
        symbol?: string | null;
        name?: string | null;
        balance?: string | null;
        amount?: string | null;
        value_usd?: string | null;
      }>;
    };
  };
}

export async function GET(req: NextRequest) {
  try {
    const address = (req.nextUrl.searchParams.get("address") || "").trim();
    if (!isValidSolanaAddress(address)) {
      return NextResponse.json({ error: "Enter a valid Solana wallet address." }, { status: 400 });
    }
    const { data, fetchedAt } = await cgFetch<RawWalletResp>(
      `/onchain/wallets/${address}/balances?networks=solana`,
      { ttlMs: 30_000 }
    );
    const attrs = data.data?.attributes;
    const holdings = (attrs?.balances || [])
      .map((b) => ({
        mint: b.address || b.token_address || "",
        symbol: (b.symbol || "TOKEN").toUpperCase(),
        name: b.name || b.symbol || "Solana Asset",
        amount: Number(b.balance ?? b.amount ?? 0),
        valueUsd: Number(b.value_usd || 0),
      }))
      .filter((h) => h.valueUsd >= 0.05)
      .sort((a, b) => b.valueUsd - a.valueUsd)
      .slice(0, 12);

    return NextResponse.json({
      address,
      totalValueUsd: Number(attrs?.total_value_usd || 0),
      holdings,
      fetchedAt,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not read wallet balances" },
      { status: 500 }
    );
  }
}
