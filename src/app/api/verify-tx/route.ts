import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isValidSolanaAddress, verifyPaymentOnMainnet } from "@/lib/solana/tx";

export const dynamic = "force-dynamic";

const VerifySchema = z.object({
  recipient: z.string().min(32).max(50),
  solAmount: z.coerce.number().positive().max(1000).default(0.1),
  memo: z.string().max(120).optional().default("ClearPay Solana"),
});

export async function POST(req: NextRequest) {
  try {
    const body = VerifySchema.parse(await req.json());
    if (!isValidSolanaAddress(body.recipient)) {
      return NextResponse.json({ error: "Invalid Solana recipient address." }, { status: 400 });
    }
    const result = await verifyPaymentOnMainnet(body);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Mainnet check failed" },
      { status: 400 }
    );
  }
}
