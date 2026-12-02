import { NextRequest, NextResponse } from "next/server";
import { cgFetch } from "@/lib/coingecko/client";
import { evaluateConsumerSafety } from "@/lib/clearpay/safety";
import { PAY_TOKENS } from "@/lib/clearpay/catalog";
import { isValidSolanaAddress } from "@/lib/solana/tx";

export const dynamic = "force-dynamic";

interface RawTokenInfo {
  data: {
    attributes: {
      address: string;
      name?: string;
      symbol?: string;
      image_url?: string | null;
      gt_score?: number | null;
      gt_verified?: boolean;
      mint_authority?: string | null;
      freeze_authority?: string | null;
      is_honeypot?: string | null;
    };
  };
}

interface RawTopHolders {
  data?: {
    attributes?: {
      holders?: Array<{ percentage?: string | number | null }>;
    };
  };
}

interface RawPools {
  data?: Array<{
    attributes?: {
      reserve_in_usd?: string | null;
    };
    relationships?: {
      base_token?: { data?: { id?: string } };
    };
  }>;
}

export async function GET(req: NextRequest) {
  try {
    let query = (req.nextUrl.searchParams.get("query") || "").trim();
    const mode = req.nextUrl.searchParams.get("mode");

    // Special consumer demo button: pull a real freshly-launched long-tail pool token from CoinGecko!
    if (mode === "fresh-risky") {
      const newPools = await cgFetch<RawPools>("/onchain/networks/solana/new_pools?page=1", {
        ttlMs: 30_000,
      });
      const candidate = (newPools.data.data || []).find(
        (p) => Number(p.attributes?.reserve_in_usd || 0) < 25_000 && p.relationships?.base_token?.data?.id
      ) || newPools.data.data?.[0];
      const baseId = candidate?.relationships?.base_token?.data?.id || "";
      query = baseId.replace(/^solana_/, "");
    }

    if (!query) {
      return NextResponse.json({ error: "Enter a coin name or Solana token address." }, { status: 400 });
    }

    // Resolve friendly symbol or search CoinGecko pools if not already a Solana mint
    let mint = query;
    const known = PAY_TOKENS.find(
      (t) => t.symbol.toLowerCase() === query.toLowerCase() || t.name.toLowerCase() === query.toLowerCase()
    );
    if (known) {
      mint = known.mint;
    } else if (!isValidSolanaAddress(mint)) {
      const searchRes = await cgFetch<{ data?: Array<{ relationships?: { base_token?: { data?: { id?: string } } } }> }>(
        `/onchain/search/pools?query=${encodeURIComponent(query)}&network=solana&page=1`,
        { ttlMs: 45_000 }
      );
      const foundId = searchRes.data.data?.[0]?.relationships?.base_token?.data?.id || "";
      mint = foundId.replace(/^solana_/, "");
    }

    if (!isValidSolanaAddress(mint)) {
      return NextResponse.json(
        { error: "Could not find a Solana coin matching that name or address." },
        { status: 404 }
      );
    }

    const [infoRes, holdersRes, poolsRes] = await Promise.all([
      cgFetch<RawTokenInfo>(`/onchain/networks/solana/tokens/${mint}/info`, { ttlMs: 45_000 }),
      cgFetch<RawTopHolders>(`/onchain/networks/solana/tokens/${mint}/top_holders`, { ttlMs: 60_000 }).catch(
        () => ({ data: { data: { attributes: { holders: [] } } }, fetchedAt: new Date().toISOString(), cached: false })
      ),
      cgFetch<RawPools>(`/onchain/networks/solana/tokens/${mint}/pools?page=1`, { ttlMs: 45_000 }).catch(
        () => ({ data: { data: [] }, fetchedAt: new Date().toISOString(), cached: false })
      ),
    ]);

    const attrs = infoRes.data.data.attributes;
    const topHoldersPctList = (holdersRes.data.data?.attributes?.holders || [])
      .map((h) => Number(h.percentage || 0))
      .filter((n) => Number.isFinite(n) && n > 0);

    const totalLiquidityUsd = (poolsRes.data.data || [])
      .map((p) => Number(p.attributes?.reserve_in_usd || 0))
      .filter((n) => Number.isFinite(n) && n > 0 && n < 500_000_000)
      .reduce((acc, n) => acc + n, 0);

    const report = evaluateConsumerSafety({
      mint,
      name: attrs.name || attrs.symbol || "Solana Token",
      symbol: (attrs.symbol || "TOKEN").toUpperCase(),
      imageUrl: attrs.image_url,
      mintAuthority: attrs.mint_authority,
      freezeAuthority: attrs.freeze_authority,
      isHoneypot: attrs.is_honeypot,
      gtScore: attrs.gt_score,
      gtVerified: attrs.gt_verified,
      topHoldersPctList,
      totalLiquidityUsd,
    });

    return NextResponse.json({ report });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Safety check failed" },
      { status: 500 }
    );
  }
}
