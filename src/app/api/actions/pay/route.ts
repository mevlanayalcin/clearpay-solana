import { NextRequest, NextResponse } from "next/server";
import { cgFetch } from "@/lib/coingecko/client";
import { formatFiat } from "@/lib/clearpay/catalog";
import { buildUnsignedSolActionTx, isValidSolanaAddress } from "@/lib/solana/tx";

export const dynamic = "force-dynamic";

const DEFAULT_RECIPIENT = "2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm";

export async function OPTIONS() {
  return new NextResponse(null, { status: 204 });
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const to = sp.get("to") && isValidSolanaAddress(sp.get("to")!) ? sp.get("to")! : DEFAULT_RECIPIENT;
  const currency = (sp.get("currency") || "eur").toLowerCase();
  const amount = Math.max(1, Number(sp.get("amount") || 25));
  const label = (sp.get("label") || "ClearPay Solana").slice(0, 50);
  const memo = (sp.get("memo") || "Payment request").slice(0, 80);

  const { data } = await cgFetch<{ solana?: Record<string, number> }>(
    `/simple/price?ids=solana&vs_currencies=${currency},usd`,
    { ttlMs: 25_000 }
  );
  const solLocal = data.solana?.[currency] || 70;
  const solAmount = Number((amount / solLocal).toFixed(4));

  return NextResponse.json({
    type: "action",
    icon: "https://clearpay.213-182-213-210.sslip.io/favicon.ico",
    title: `Pay ${formatFiat(amount, currency)} to ${label}`,
    description: `${memo} · Live CoinGecko conversion: ${solAmount} SOL (~${formatFiat(amount, currency)}). Network fee under 1 cent.`,
    label: `Pay ${formatFiat(amount, currency)} (${solAmount} SOL)`,
    links: {
      actions: [
        {
          label: `Pay ${formatFiat(amount, currency)} (${solAmount} SOL)`,
          href: `/api/actions/pay?to=${encodeURIComponent(to)}&currency=${encodeURIComponent(currency)}&amount=${amount}&memo=${encodeURIComponent(memo)}`,
        },
      ],
    },
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { account?: string };
    const payer = body.account?.trim() || "";
    if (!isValidSolanaAddress(payer)) {
      return NextResponse.json({ error: "Invalid payer account" }, { status: 400 });
    }
    const sp = req.nextUrl.searchParams;
    const to = sp.get("to") && isValidSolanaAddress(sp.get("to")!) ? sp.get("to")! : DEFAULT_RECIPIENT;
    const currency = (sp.get("currency") || "eur").toLowerCase();
    const amount = Math.max(1, Number(sp.get("amount") || 25));
    const memo = (sp.get("memo") || "ClearPay Solana").slice(0, 80);

    const { data } = await cgFetch<{ solana?: Record<string, number> }>(
      `/simple/price?ids=solana&vs_currencies=${currency},usd`,
      { ttlMs: 25_000 }
    );
    const solLocal = data.solana?.[currency] || 70;
    const solAmount = Number((amount / solLocal).toFixed(5));

    const transaction = await buildUnsignedSolActionTx({
      payer,
      recipient: to,
      solAmount,
      memo,
    });

    return NextResponse.json({
      transaction,
      message: `Ready to send ${solAmount} SOL (${formatFiat(amount, currency)}) — powered by CoinGecko live rates.`,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not build payment transaction" },
      { status: 400 }
    );
  }
}
