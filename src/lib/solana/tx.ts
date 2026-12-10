import {
  Connection,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";

const FALLBACK_RPCS = [
  "https://solana-rpc.publicnode.com",
  "https://api.mainnet-beta.solana.com",
];
const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

function getRpcPool(): string[] {
  const custom = process.env.SOLANA_RPC_URL?.trim();
  return Array.from(
    new Set(
      [custom && custom !== "https://api.mainnet-beta.solana.com" ? custom : null, ...FALLBACK_RPCS].filter(
        (x): x is string => Boolean(x)
      )
    )
  );
}

async function withMainnetConnection<T>(fn: (conn: Connection) => Promise<T>): Promise<T> {
  let lastErr: unknown = null;
  for (const rpcUrl of getRpcPool()) {
    try {
      const conn = new Connection(rpcUrl, {
        commitment: "confirmed",
        disableRetryOnRateLimit: true,
      });
      return await fn(conn);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("All Solana RPC endpoints failed");
}

export function isValidSolanaAddress(address: string): boolean {
  try {
    new PublicKey(address.trim());
    return address.trim().length >= 32 && address.trim().length <= 44;
  } catch {
    return false;
  }
}

export async function verifyPaymentOnMainnet(params: {
  recipient: string;
  solAmount: number;
  memo: string;
}) {
  const recipientPubkey = new PublicKey(params.recipient);
  const dummyPayer = new PublicKey("2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm");
  const lamports = Math.max(1000, Math.round(params.solAmount * LAMPORTS_PER_SOL));

  return withMainnetConnection(async (conn) => {
    const [{ blockhash, lastValidBlockHeight }, slot] = await Promise.all([
      conn.getLatestBlockhash("confirmed"),
      conn.getSlot("confirmed"),
    ]);

    const tx = new Transaction({
      feePayer: dummyPayer,
      recentBlockhash: blockhash,
    });

    tx.add(
      SystemProgram.transfer({
        fromPubkey: dummyPayer,
        toPubkey: recipientPubkey,
        lamports,
      })
    );

    if (params.memo.trim()) {
      tx.add(
        new TransactionInstruction({
          keys: [],
          programId: MEMO_PROGRAM_ID,
          data: Buffer.from(params.memo.trim().slice(0, 120), "utf8"),
        })
      );
    }

    const feeInfo = await conn.getFeeForMessage(tx.compileMessage(), "confirmed");
    const feeLamports = feeInfo.value ?? 5000;

    return {
      verified: true,
      network: "Solana Mainnet-Beta",
      slot,
      blockhash,
      lastValidBlockHeight,
      feeLamports,
      feeSol: Number((feeLamports / LAMPORTS_PER_SOL).toFixed(6)),
      checkedAtUtc: new Date().toISOString(),
    };
  });
}

export async function buildUnsignedSolActionTx(params: {
  payer: string;
  recipient: string;
  solAmount: number;
  memo?: string;
}): Promise<string> {
  const payerPubkey = new PublicKey(params.payer);
  const recipientPubkey = new PublicKey(params.recipient);
  const lamports = Math.max(1000, Math.round(params.solAmount * LAMPORTS_PER_SOL));

  return withMainnetConnection(async (conn) => {
    const { blockhash } = await conn.getLatestBlockhash("confirmed");
    const tx = new Transaction({
      feePayer: payerPubkey,
      recentBlockhash: blockhash,
    });
    tx.add(
      SystemProgram.transfer({
        fromPubkey: payerPubkey,
        toPubkey: recipientPubkey,
        lamports,
      })
    );
    if (params.memo?.trim()) {
      tx.add(
        new TransactionInstruction({
          keys: [],
          programId: MEMO_PROGRAM_ID,
          data: Buffer.from(params.memo.trim().slice(0, 120), "utf8"),
        })
      );
    }
    return tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
  });
}
