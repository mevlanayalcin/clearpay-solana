import { NextRequest, NextResponse } from "next/server";
import { cgFetch } from "@/lib/coingecko/client";
import { formatFiat, getCurrency } from "@/lib/clearpay/catalog";
import { buildUnsignedSolActionTx, isValidSolanaAddress } from "@/lib/solana/tx";

export const dynamic = "force-dynamic";

const DEFAULT_RECIPIENT = "2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm";

const ACTION_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type,Authorization,Accept-Encoding",
  "X-Action-Version": "2.2",
  "X-Blockchain-Ids": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
};

function parseSafeAmount(raw: string | null, fallback = 25): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(100_000, Math.max(0.5, n));
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: ACTION_HEADERS });
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const to = sp.get("to") && isValidSolanaAddress(sp.get("to")!) ? sp.get("to")! : DEFAULT_RECIPIENT;
  const curr = getCurrency(sp.get("currency") || "eur");
  const amount = parseSafeAmount(sp.get("amount"), 25);
  const label = (sp.get("label") || "ClearPay Solana").slice(0, 50);
  const memo = (sp.get("memo") || "Payment request").slice(0, 80);

  const { data } = await cgFetch<{ solana?: Record<string, number> }>(
    `/simple/price?ids=solana&vs_currencies=${curr.code},usd`,
    { ttlMs: 25_000 }
  );
  const solLocal = data.solana?.[curr.code] && data.solana[curr.code] > 0 ? data.solana[curr.code] : 70;
  const solAmount = Number((amount / solLocal).toFixed(4));

  return NextResponse.json(
    {
      type: "action",
      icon: "https://clearpay.213-182-213-210.sslip.io/icon.png",
      title: `Pay ${formatFiat(amount, curr.code)} to ${label}`,
      description: `${memo} · Live CoinGecko conversion: ${solAmount} SOL (~${formatFiat(amount, curr.code)}). Network fee under 1 cent.`,
      label: `Pay ${formatFiat(amount, curr.code)} (${solAmount} SOL)`,
      links: {
        actions: [
          {
            type: "transaction",
            label: `Pay ${formatFiat(amount, curr.code)} (${solAmount} SOL)`,
            href: `/api/actions/pay?to=${encodeURIComponent(to)}&currency=${encodeURIComponent(curr.code)}&amount=${amount}&memo=${encodeURIComponent(memo)}`,
          },
        ],
      },
    },
    { headers: ACTION_HEADERS }
  );
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { account?: string };
    const payer = body.account?.trim() || "";
    if (!isValidSolanaAddress(payer)) {
      return NextResponse.json({ error: "Invalid payer account" }, { status: 400, headers: ACTION_HEADERS });
    }
    const sp = req.nextUrl.searchParams;
    const to = sp.get("to") && isValidSolanaAddress(sp.get("to")!) ? sp.get("to")! : DEFAULT_RECIPIENT;
    const curr = getCurrency(sp.get("currency") || "eur");
    const amount = parseSafeAmount(sp.get("amount"), 25);
    const memo = (sp.get("memo") || "ClearPay Solana").slice(0, 80);

    const { data } = await cgFetch<{ solana?: Record<string, number> }>(
      `/simple/price?ids=solana&vs_currencies=${curr.code},usd`,
      { ttlMs: 25_000 }
    );
    const solLocal = data.solana?.[curr.code] && data.solana[curr.code] > 0 ? data.solana[curr.code] : 70;
    const solAmount = Number((amount / solLocal).toFixed(5));

    const transaction = await buildUnsignedSolActionTx({
      payer,
      recipient: to,
      solAmount,
      memo,
    });

    return NextResponse.json(
      {
        type: "transaction",
        transaction,
        message: `Ready to send ${solAmount} SOL (${formatFiat(amount, curr.code)}) — powered by CoinGecko live rates.`,
      },
      { headers: ACTION_HEADERS }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not build payment transaction" },
      { status: 400, headers: ACTION_HEADERS }
    );
  }
}
