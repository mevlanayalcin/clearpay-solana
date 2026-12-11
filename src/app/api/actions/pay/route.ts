import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { LAMPORTS_PER_SOL } from "@solana/web3.js";
import { cgFetch } from "@/lib/coingecko/client";
import { formatFiat, getCurrency } from "@/lib/clearpay/catalog";
import {
  buildUnsignedSolActionTx,
  isValidSolanaAddress,
  signBlinkQuote,
  verifyBlinkQuote,
} from "@/lib/solana/tx";

export const dynamic = "force-dynamic";

const DEMO_PREVIEW_RECIPIENT = "2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm";
const QUOTE_TTL_MS = 120_000;
const MAX_RATE_DRIFT_PCT = 2.0;

const ACTION_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type,Authorization,Accept-Encoding",
  "X-Action-Version": "2.2",
  "X-Blockchain-Ids": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
};

function shortAddr(addr: string): string {
  return `${addr.slice(0, 4)}...${addr.slice(-4)}`;
}

function parseStrictAmount(raw: string | null): number | null {
  if (raw === null || raw.trim() === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0.5 || n > 100_000) return null;
  return n;
}

async function fetchLiveSolRate(currencyCode: string): Promise<number | null> {
  const { data } = await cgFetch<{ solana?: Record<string, number> }>(
    `/simple/price?ids=solana&vs_currencies=${encodeURIComponent(currencyCode)},usd`,
    { ttlMs: 25_000 }
  );
  const rate = data.solana?.[currencyCode];
  return typeof rate === "number" && Number.isFinite(rate) && rate > 0 ? rate : null;
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: ACTION_HEADERS });
}

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const rawTo = sp.get("to")?.trim() || null;
    if (rawTo !== null && !isValidSolanaAddress(rawTo)) {
      return NextResponse.json(
        { message: "Invalid Solana recipient address in 'to' query parameter." },
        { status: 400, headers: ACTION_HEADERS }
      );
    }

    const rawAmount = sp.get("amount");
    if (rawAmount !== null && parseStrictAmount(rawAmount) === null) {
      return NextResponse.json(
        { message: "Invalid 'amount' parameter. Must be a number between 0.5 and 100,000." },
        { status: 400, headers: ACTION_HEADERS }
      );
    }

    // Both explicit valid recipient ('to') AND explicit valid 'amount' are required for any signable action
    const parsedAmount = parseStrictAmount(rawAmount);
    const isDemoPreview = rawTo === null || parsedAmount === null;
    const resolvedTo = rawTo ?? DEMO_PREVIEW_RECIPIENT;
    const curr = getCurrency(sp.get("currency") || "eur");
    const amount = parsedAmount ?? 25;
    const label = (sp.get("label") || "ClearPay Solana").slice(0, 50);
    const memo = (sp.get("memo") || "Payment request").slice(0, 80);

    const solLocal = await fetchLiveSolRate(curr.code);
    if (solLocal === null) {
      return NextResponse.json(
        { message: `Live CoinGecko SOL/${curr.code.toUpperCase()} rate is temporarily unavailable.` },
        { status: 503, headers: ACTION_HEADERS }
      );
    }

    const lamports = Math.round((amount / solLocal) * LAMPORTS_PER_SOL);
    if (!Number.isSafeInteger(lamports) || lamports <= 0) {
      return NextResponse.json(
        { message: "Computed transfer amount is below 1 lamport." },
        { status: 400, headers: ACTION_HEADERS }
      );
    }
    const solDisplay = (lamports / LAMPORTS_PER_SOL).toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
    const issuedAt = Date.now();
    const expiresAt = issuedAt + QUOTE_TTL_MS;
    const invoiceId = `CP-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
    const quoteSig = signBlinkQuote({
      invoiceId,
      to: resolvedTo,
      currency: curr.code,
      amount,
      lamports,
      issuedAt,
      expiresAt,
    });

    return NextResponse.json(
      {
        type: "action",
        icon: "https://clearpay.94-237-97-125.sslip.io/icon.png",
        title: isDemoPreview
          ? `[Preview] Pay ${formatFiat(amount, curr.code)} to ${label} (${shortAddr(resolvedTo)})`
          : `Pay ${formatFiat(amount, curr.code)} to ${label} (${shortAddr(resolvedTo)})`,
        description: isDemoPreview
          ? `${memo} · Preview quote only (pass both ?to=<recipient>&amount=<value> for a signable Blink). Live CoinGecko FX: ${solDisplay} SOL (${lamports} lamports, ~${formatFiat(amount, curr.code)}). Recipient receives SOL.`
          : `${memo} · Invoice ${invoiceId} · Recipient (${shortAddr(resolvedTo)}) receives exact ${solDisplay} SOL (${lamports} lamports, ~${formatFiat(amount, curr.code)} via live CoinGecko FX). Server-signed quote valid for 2 min.`,
        label: isDemoPreview
          ? `Preview Only (${solDisplay} SOL)`
          : `Send ${solDisplay} SOL (${formatFiat(amount, curr.code)})`,
        disabled: isDemoPreview,
        links: {
          actions: isDemoPreview
            ? []
            : [
                {
                  type: "transaction",
                  label: `Send ${solDisplay} SOL (${formatFiat(amount, curr.code)})`,
                  href: `/api/actions/pay?invoiceId=${encodeURIComponent(invoiceId)}&to=${encodeURIComponent(resolvedTo)}&currency=${encodeURIComponent(curr.code)}&amount=${amount}&lamports=${lamports}&issuedAt=${issuedAt}&expiresAt=${expiresAt}&quoteSig=${quoteSig}&memo=${encodeURIComponent(memo)}`,
                },
              ],
        },
      },
      { headers: ACTION_HEADERS }
    );
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : "Failed to load ClearPay Blink metadata." },
      { status: 500, headers: ACTION_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { account?: string };
    const payer = body?.account?.trim() || "";
    if (!isValidSolanaAddress(payer)) {
      return NextResponse.json(
        { message: "Invalid or missing payer Solana account." },
        { status: 400, headers: ACTION_HEADERS }
      );
    }

    const sp = req.nextUrl.searchParams;
    const to = sp.get("to")?.trim() || "";
    if (!isValidSolanaAddress(to)) {
      return NextResponse.json(
        { message: "Explicit valid recipient Solana address ('to') is required for signable transactions." },
        { status: 400, headers: ACTION_HEADERS }
      );
    }

    const amount = parseStrictAmount(sp.get("amount"));
    if (amount === null) {
      return NextResponse.json(
        { message: "Explicit valid payment 'amount' (0.5..100,000) is required." },
        { status: 400, headers: ACTION_HEADERS }
      );
    }

    const curr = getCurrency(sp.get("currency") || "eur");
    const memo = (sp.get("memo") || "ClearPay Solana").slice(0, 80);

    const invoiceId = sp.get("invoiceId")?.trim() || "";
    const lamportsRaw = sp.get("lamports");
    const issuedAtRaw = sp.get("issuedAt");
    const expiresAtRaw = sp.get("expiresAt");
    const quoteSig = sp.get("quoteSig")?.trim() || "";
    const lamports = lamportsRaw !== null && /^\d+$/.test(lamportsRaw) ? Number(lamportsRaw) : NaN;
    const issuedAt = issuedAtRaw !== null && /^\d+$/.test(issuedAtRaw) ? Number(issuedAtRaw) : NaN;
    const expiresAt = expiresAtRaw !== null && /^\d+$/.test(expiresAtRaw) ? Number(expiresAtRaw) : NaN;

    if (
      !/^CP-[A-F0-9]{12}$/.test(invoiceId) ||
      !Number.isSafeInteger(lamports) ||
      lamports <= 0 ||
      !Number.isFinite(issuedAt) ||
      !Number.isFinite(expiresAt) ||
      !quoteSig
    ) {
      return NextResponse.json(
        { message: "Server-issued bound quote (invoiceId, lamports, issuedAt, expiresAt, quoteSig) is required. Fetch GET /api/actions/pay first." },
        { status: 400, headers: ACTION_HEADERS }
      );
    }

    if (!verifyBlinkQuote({ invoiceId, to, currency: curr.code, amount, lamports, issuedAt, expiresAt, quoteSig })) {
      return NextResponse.json(
        { message: "Invalid or altered payment quote signature. Refresh the Blink before signing." },
        { status: 400, headers: ACTION_HEADERS }
      );
    }

    if (Date.now() > expiresAt) {
      return NextResponse.json(
        { message: "Payment quote expired. Refresh the Blink to get a fresh CoinGecko rate." },
        { status: 409, headers: ACTION_HEADERS }
      );
    }

    const solLocal = await fetchLiveSolRate(curr.code);
    if (solLocal === null) {
      return NextResponse.json(
        { message: `Live CoinGecko SOL/${curr.code.toUpperCase()} rate unavailable; refusing to build transaction.` },
        { status: 503, headers: ACTION_HEADERS }
      );
    }

    const liveLamports = Math.round((amount / solLocal) * LAMPORTS_PER_SOL);
    const driftPct = (Math.abs(liveLamports - lamports) / lamports) * 100;
    if (driftPct > MAX_RATE_DRIFT_PCT) {
      return NextResponse.json(
        { message: `SOL rate moved ${driftPct.toFixed(2)}% since preview. Refresh quote before signing.` },
        { status: 409, headers: ACTION_HEADERS }
      );
    }

    // Strip any user-injected ref=CP-... token from free-text memo so it can never conflict with canonical prefix
    const cleanUserMemo = memo.replace(/ref=CP-[A-F0-9]{12}/gi, "").trim();
    const boundMemo = (cleanUserMemo ? `ref=${invoiceId}|${cleanUserMemo}` : `ref=${invoiceId}`).slice(0, 120);
    const built = await buildUnsignedSolActionTx({
      payer,
      recipient: to,
      lamports,
      memo: boundMemo,
    });

    const solDisplay = (built.lamports / LAMPORTS_PER_SOL).toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
    return NextResponse.json(
      {
        type: "transaction",
        transaction: built.transaction,
        message: `Ready to send exact ${solDisplay} SOL (${built.lamports} lamports, ~${formatFiat(amount, curr.code)}) for invoice ${invoiceId} to ${shortAddr(built.recipient)} — powered by live CoinGecko FX.`,
      },
      { headers: ACTION_HEADERS }
    );
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : "Could not build payment transaction." },
      { status: 400, headers: ACTION_HEADERS }
    );
  }
}
