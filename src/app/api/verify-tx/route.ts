import { NextRequest, NextResponse } from "next/server";
import { LAMPORTS_PER_SOL } from "@solana/web3.js";
import { z } from "zod";
import {
  estimateMainnetPaymentFee,
  isValidSolanaAddress,
  verifyBlinkQuote,
  verifyConfirmedSignatureOnMainnet,
} from "@/lib/solana/tx";

export const dynamic = "force-dynamic";

const VerifySchema = z.object({
  invoiceId: z.string().regex(/^CP-[A-F0-9]{12}$/).optional(),
  recipient: z.string().min(32).max(50).optional(),
  expectedPayer: z.string().min(32).max(50).optional(),
  solAmount: z.coerce.number().positive().max(1000).optional(),
  expectedLamports: z.coerce.number().int().positive().optional(),
  currency: z.string().max(12).optional(),
  amount: z.coerce.number().positive().optional(),
  issuedAt: z.coerce.number().int().positive().optional(),
  expiresAt: z.coerce.number().int().positive().optional(),
  quoteSig: z.string().min(16).max(128).optional(),
  memo: z.string().max(120).optional().default("ClearPay Solana"),
  signature: z.string().min(64).max(100).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const body = VerifySchema.parse(await req.json());
    if (body.signature) {
      if (!body.recipient || !isValidSolanaAddress(body.recipient)) {
        return NextResponse.json(
          { error: "Expected recipient Solana address is required to verify invoice settlement." },
          { status: 400 }
        );
      }
      const minLamports =
        body.expectedLamports ??
        (body.solAmount && body.solAmount > 0 ? Math.round(body.solAmount * LAMPORTS_PER_SOL) : 0);
      if (!Number.isSafeInteger(minLamports) || minLamports <= 0) {
        return NextResponse.json(
          { error: "Expected lamports (or positive solAmount) is required to verify invoice settlement." },
          { status: 400 }
        );
      }
      // Require a server-signed Blink quote binding a unique invoiceId and execution window
      if (!body.invoiceId || !body.quoteSig || !body.currency || !body.amount || !body.issuedAt || !body.expiresAt) {
        return NextResponse.json(
          { error: "Server-issued signed invoice quote (invoiceId, quoteSig, currency, amount, issuedAt, expiresAt, expectedLamports) is required for settlement verification." },
          { status: 400 }
        );
      }
      const quoteValid = verifyBlinkQuote({
        invoiceId: body.invoiceId,
        to: body.recipient.trim(),
        currency: body.currency.toLowerCase(),
        amount: body.amount,
        lamports: minLamports,
        issuedAt: body.issuedAt,
        expiresAt: body.expiresAt,
        quoteSig: body.quoteSig.trim(),
      });
      if (!quoteValid) {
        return NextResponse.json(
          { error: "Invalid or altered invoice quoteSig; refusing to verify against unauthenticated parameters." },
          { status: 400 }
        );
      }
      if (body.expectedPayer && !isValidSolanaAddress(body.expectedPayer)) {
        return NextResponse.json({ error: "Invalid expectedPayer Solana address." }, { status: 400 });
      }
      const receipt = await verifyConfirmedSignatureOnMainnet(body.signature, {
        invoiceId: body.invoiceId,
        recipient: body.recipient.trim(),
        minLamports,
        issuedAt: body.issuedAt,
        expiresAt: body.expiresAt,
        expectedPayer: body.expectedPayer?.trim(),
      });
      const status = receipt.settled ? 200 : receipt.matchError?.includes("already settled") ? 409 : 422;
      return NextResponse.json({ ...receipt, invoiceBound: true }, { status });
    }
    if (!body.recipient || !isValidSolanaAddress(body.recipient)) {
      return NextResponse.json({ error: "Invalid Solana recipient address." }, { status: 400 });
    }
    if (!body.solAmount || body.solAmount <= 0) {
      return NextResponse.json({ error: "Positive solAmount is required for fee preflight." }, { status: 400 });
    }
    const result = await estimateMainnetPaymentFee({
      recipient: body.recipient,
      solAmount: body.solAmount,
      memo: body.memo,
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Mainnet check failed" },
      { status: 400 }
    );
  }
}
