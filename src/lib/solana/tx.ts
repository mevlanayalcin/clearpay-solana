import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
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

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Solana RPC timeout after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function withMainnetConnection<T>(fn: (conn: Connection) => Promise<T>, timeoutMs = 5_000): Promise<T> {
  let lastErr: unknown = null;
  for (const rpcUrl of getRpcPool()) {
    try {
      const conn = new Connection(rpcUrl, {
        commitment: "confirmed",
        disableRetryOnRateLimit: true,
      });
      return await withTimeout(fn(conn), timeoutMs);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("All Solana RPC endpoints failed");
}

// Process-unique ephemeral CSPRNG secret when env secrets are unset — never a public source-code literal
const PROCESS_EPHEMERAL_HMAC_SECRET = crypto.randomBytes(32).toString("hex");

function getQuoteHmacSecret(): string {
  return (
    process.env.BLINK_QUOTE_SECRET?.trim() ||
    process.env.COINGECKO_API_KEY?.trim() ||
    PROCESS_EPHEMERAL_HMAC_SECRET
  );
}

export function signBlinkQuote(params: {
  invoiceId: string;
  to: string;
  currency: string;
  amount: number;
  lamports: number;
  issuedAt: number;
  expiresAt: number;
}): string {
  const payload = `${params.invoiceId}|${params.to}|${params.currency}|${params.amount}|${params.lamports}|${params.issuedAt}|${params.expiresAt}`;
  return crypto.createHmac("sha256", getQuoteHmacSecret()).update(payload).digest("hex").slice(0, 32);
}

export function verifyBlinkQuote(params: {
  invoiceId: string;
  to: string;
  currency: string;
  amount: number;
  lamports: number;
  issuedAt: number;
  expiresAt: number;
  quoteSig: string;
}): boolean {
  if (!/^[a-f0-9]{32}$/.test(params.quoteSig)) return false;
  const expected = signBlinkQuote(params);
  return crypto.timingSafeEqual(Buffer.from(expected, "utf8"), Buffer.from(params.quoteSig, "utf8"));
}

export function isValidSolanaAddress(address: string): boolean {
  try {
    new PublicKey(address.trim());
    return address.trim().length >= 32 && address.trim().length <= 44;
  } catch {
    return false;
  }
}

const DEFAULT_SETTLEMENT_DB_PATH = path.join(process.cwd(), "data", "settlements", "settlements.sqlite");

interface SqliteStatement {
  run(...params: unknown[]): { changes: number | bigint };
  get(...params: unknown[]): Record<string, unknown> | undefined;
}
interface SqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
  close(): void;
}

function openSettlementDb(dbPath = DEFAULT_SETTLEMENT_DB_PATH): SqliteDatabase {
  const dir = path.dirname(dbPath);
  fs.mkdirSync(dir, { recursive: true });
  const req = createRequire(import.meta.url);
  const { DatabaseSync } = req("node:sqlite") as { DatabaseSync: new (p: string) => SqliteDatabase };
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS settlements (
      signature TEXT PRIMARY KEY,
      invoice_id TEXT NOT NULL,
      settled_at_utc TEXT NOT NULL
    );
  `);

  // Fail-closed migration of any legacy per-signature .json settlement files into SQLite before serving claims
  const legacyFiles = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  if (legacyFiles.length > 0) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const migratedPaths: string[] = [];
      for (const fname of legacyFiles) {
        const full = path.join(dir, fname);
        let parsed: { signature?: unknown; invoiceId?: unknown; settledAtUtc?: unknown };
        try {
          parsed = JSON.parse(fs.readFileSync(full, "utf8")) as typeof parsed;
        } catch {
          throw new Error(`Unreadable legacy settlement record '${fname}'; failing closed.`);
        }
        if (typeof parsed.signature !== "string" || !parsed.signature.trim() || typeof parsed.invoiceId !== "string" || !parsed.invoiceId.trim()) {
          throw new Error(`Malformed legacy settlement record '${fname}'; failing closed.`);
        }
        const sig = parsed.signature.trim();
        const inv = parsed.invoiceId.trim();
        const existing = db.prepare("SELECT invoice_id FROM settlements WHERE signature = ?").get(sig) as { invoice_id?: string } | undefined;
        if (existing && existing.invoice_id !== inv) {
          throw new Error(`Conflicting legacy settlement record '${fname}' for signature ${sig.slice(0, 12)}...; failing closed.`);
        }
        if (!existing) {
          db.prepare("INSERT INTO settlements (signature, invoice_id, settled_at_utc) VALUES (?, ?, ?)").run(
            sig,
            inv,
            typeof parsed.settledAtUtc === "string" ? parsed.settledAtUtc : new Date().toISOString()
          );
        }
        migratedPaths.push(full);
      }
      db.exec("COMMIT");
      for (const full of migratedPaths) {
        fs.rmSync(full, { force: true });
      }
    } catch (err) {
      try {
        db.exec("ROLLBACK");
      } catch {
        // ignore
      }
      db.close();
      throw err;
    }
  }

  return db;
}

/**
 * ACID-transactional, cross-process, crash-safe settlement claim backed by SQLite WAL with PRIMARY KEY(signature).
 * Signature and invoice_id commit atomically in one BEGIN IMMEDIATE transaction:
 * - An interrupted/uncommitted writer leaves no committed row (signature remains claimable).
 * - After commit & across restarts/workers, retrying the same invoiceId is idempotent while a competing invoiceId is rejected.
 */
export function claimInvoiceSettlementDurable(
  signature: string,
  invoiceId: string,
  dbPath = DEFAULT_SETTLEMENT_DB_PATH
): { ok: boolean; idempotentReplay: boolean; existingInvoiceId?: string } {
  const sig = signature.trim();
  const db = openSettlementDb(dbPath);
  try {
    db.exec("BEGIN IMMEDIATE");
    const ins = db
      .prepare("INSERT OR IGNORE INTO settlements (signature, invoice_id, settled_at_utc) VALUES (?, ?, ?)")
      .run(sig, invoiceId, new Date().toISOString());
    const row = db
      .prepare("SELECT invoice_id FROM settlements WHERE signature = ?")
      .get(sig) as { invoice_id?: string } | undefined;
    db.exec("COMMIT");

    const inserted = Number(ins.changes) > 0;
    if (inserted) {
      return { ok: true, idempotentReplay: false };
    }
    const existingId = typeof row?.invoice_id === "string" ? row.invoice_id : undefined;
    if (existingId === invoiceId) {
      return { ok: true, idempotentReplay: true, existingInvoiceId: existingId };
    }
    return { ok: false, idempotentReplay: false, existingInvoiceId: existingId };
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // ignore if transaction already rolled back
    }
    throw err;
  } finally {
    db.close();
  }
}

export const claimInvoiceSettlementIdempotent = claimInvoiceSettlementDurable;

const CANONICAL_MEMO_PREFIX_RE = /^ref=(CP-[A-F0-9]{12})(?:\||$)/;
const ANY_INVOICE_REF_RE = /ref=(CP-[A-F0-9]{12})/gi;

export function matchParsedSolTransfer(
  parsedTx: {
    slot?: number;
    blockTime?: number | null;
    meta?: {
      err: unknown;
      preBalances?: number[];
      postBalances?: number[];
    } | null;
    transaction?: {
      message?: {
        accountKeys?: Array<{ pubkey: { toBase58(): string } | string } | string>;
        instructions?: ReadonlyArray<unknown>;
      };
    };
  } | null,
  expected: {
    invoiceId: string;
    recipient: string;
    minLamports: number;
    issuedAt: number;
    expiresAt: number;
    expectedPayer?: string;
  }
): { matched: boolean; actualLamports: number; payerMatched: boolean | null; invoiceRefMatched: boolean; windowMatched: boolean; reason?: string } {
  if (!parsedTx) {
    return { matched: false, actualLamports: 0, payerMatched: null, invoiceRefMatched: false, windowMatched: false, reason: "Transaction not found or not yet confirmed on mainnet." };
  }
  if (!parsedTx.meta || parsedTx.meta.err !== null) {
    return {
      matched: false,
      actualLamports: 0,
      payerMatched: null,
      invoiceRefMatched: false,
      windowMatched: false,
      reason: !parsedTx.meta ? "Transaction metadata unavailable; cannot confirm execution success." : "Transaction failed on-chain.",
    };
  }
  // Enforce exact signed quote window at Solana blockTime (1-second) precision — zero unauthenticated grace margin
  const blockTimeSec = typeof parsedTx.blockTime === "number" ? parsedTx.blockTime : null;
  const issuedAtSec = Math.floor(expected.issuedAt / 1000);
  const expiresAtSec = Math.floor(expected.expiresAt / 1000);
  const windowMatched = Boolean(
    blockTimeSec !== null &&
      blockTimeSec >= issuedAtSec &&
      blockTimeSec <= expiresAtSec
  );
  if (!windowMatched) {
    return {
      matched: false,
      actualLamports: 0,
      payerMatched: null,
      invoiceRefMatched: false,
      windowMatched: false,
      reason: `Confirmed transaction blockTime (${blockTimeSec ?? "null"}) falls outside signed execution window [${issuedAtSec}, ${expiresAtSec}].`,
    };
  }

  const instructions = parsedTx.transaction?.message?.instructions ?? [];
  let transferredLamports = 0;
  let matchedFromPayer = false;
  const canonicalPrefixIds: string[] = [];
  const allMentionedIds = new Set<string>();

  for (const rawIx of instructions) {
    const ix = rawIx as {
      program?: string;
      programId?: string | { toBase58(): string };
      parsed?: unknown;
      data?: string;
    };
    const parsedObj =
      ix?.parsed && typeof ix.parsed === "object"
        ? (ix.parsed as { type?: string; info?: { source?: string; destination?: string; lamports?: number } })
        : null;
    if (
      ix?.program === "system" &&
      parsedObj?.type === "transfer" &&
      parsedObj?.info?.destination === expected.recipient &&
      typeof parsedObj?.info?.lamports === "number"
    ) {
      if (expected.expectedPayer && parsedObj.info.source !== expected.expectedPayer) {
        continue;
      }
      transferredLamports += parsedObj.info.lamports;
      if (expected.expectedPayer && parsedObj.info.source === expected.expectedPayer) {
        matchedFromPayer = true;
      }
    }
    // Parse SPL Memo instructions strictly: require one canonical prefix `^ref=<invoiceId>(?:\||$)` and reject any conflicting reference
    const progIdStr = typeof ix?.programId === "string" ? ix.programId : ix?.programId?.toBase58?.() ?? "";
    if (ix?.program === "spl-memo" || progIdStr === MEMO_PROGRAM_ID.toBase58()) {
      const memoText = typeof ix.parsed === "string" ? ix.parsed : typeof ix.data === "string" ? ix.data : "";
      const prefixMatch = memoText.match(CANONICAL_MEMO_PREFIX_RE);
      if (prefixMatch?.[1]) {
        canonicalPrefixIds.push(prefixMatch[1]);
      }
      for (const m of memoText.matchAll(ANY_INVOICE_REF_RE)) {
        if (m[1]) allMentionedIds.add(m[1].toUpperCase());
      }
    }
  }

  // Must have exactly ONE canonical prefix invoice ID matching expected.invoiceId AND zero conflicting invoice refs anywhere in the tx
  const invoiceRefMatched =
    canonicalPrefixIds.length === 1 &&
    canonicalPrefixIds[0] === expected.invoiceId &&
    allMentionedIds.size === 1 &&
    allMentionedIds.has(expected.invoiceId);

  if (!invoiceRefMatched) {
    return {
      matched: false,
      actualLamports: transferredLamports,
      payerMatched: expected.expectedPayer ? matchedFromPayer : null,
      invoiceRefMatched: false,
      windowMatched: true,
      reason:
        allMentionedIds.size > 1 || canonicalPrefixIds.length > 1
          ? `Ambiguous transaction contains multiple or conflicting invoice references (${Array.from(allMentionedIds).join(", ")}).`
          : `Confirmed transaction does not carry canonical invoice prefix 'ref=${expected.invoiceId}' in SPL Memo.`,
    };
  }
  if (transferredLamports >= expected.minLamports) {
    return {
      matched: true,
      actualLamports: transferredLamports,
      payerMatched: expected.expectedPayer ? matchedFromPayer : null,
      invoiceRefMatched: true,
      windowMatched: true,
    };
  }
  return {
    matched: false,
    actualLamports: transferredLamports,
    payerMatched: expected.expectedPayer ? matchedFromPayer : null,
    invoiceRefMatched: true,
    windowMatched: true,
    reason: `Confirmed transaction transferred ${transferredLamports} lamports, below expected ${expected.minLamports} lamports.`,
  };
}

/**
 * Estimates Solana Mainnet network fee and fetches a live blockhash/slot for preflight.
 * This is a pre-sign fee estimate, NOT proof of payment settlement.
 */
export async function estimateMainnetPaymentFee(params: {
  recipient: string;
  solAmount: number;
  memo: string;
}) {
  if (!Number.isFinite(params.solAmount) || params.solAmount <= 0) {
    throw new Error("Transfer amount must be positive.");
  }
  const recipientPubkey = new PublicKey(params.recipient);
  const dummyPayer = new PublicKey("2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm");
  const lamports = Math.round(params.solAmount * LAMPORTS_PER_SOL);
  if (lamports <= 0) {
    throw new Error("Transfer amount is below 1 lamport.");
  }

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
    const feeLamports = feeInfo.value;

    return {
      kind: "MAINNET_FEE_PREFLIGHT" as const,
      preflightOk: true,
      settled: false,
      network: "Solana Mainnet-Beta",
      slot,
      blockhash,
      lastValidBlockHeight,
      feeLamports: feeLamports ?? null,
      feeSol: feeLamports !== null ? Number((feeLamports / LAMPORTS_PER_SOL).toFixed(6)) : null,
      checkedAtUtc: new Date().toISOString(),
    };
  });
}

export const verifyPaymentOnMainnet = estimateMainnetPaymentFee;

export async function verifyConfirmedSignatureOnMainnet(
  signature: string,
  expected: {
    invoiceId: string;
    recipient: string;
    minLamports: number;
    issuedAt: number;
    expiresAt: number;
    expectedPayer?: string;
  }
) {
  return withMainnetConnection(async (conn) => {
    const parsedTx = await conn.getParsedTransaction(signature.trim(), {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });
    const match = matchParsedSolTransfer(parsedTx, expected);
    if (!match.matched) {
      return {
        kind: "CONFIRMED_RECEIPT" as const,
        signature: signature.trim(),
        invoiceId: expected.invoiceId,
        settled: false,
        verified: false,
        idempotentReplay: false,
        expectedRecipient: expected.recipient,
        expectedMinLamports: expected.minLamports,
        actualLamports: match.actualLamports,
        payerMatched: match.payerMatched,
        invoiceRefMatched: match.invoiceRefMatched,
        windowMatched: match.windowMatched,
        matchError: match.reason ?? null,
        slot: parsedTx?.slot ?? null,
        err: parsedTx?.meta?.err ? JSON.stringify(parsedTx.meta.err) : null,
        network: "Solana Mainnet-Beta",
        checkedAtUtc: new Date().toISOString(),
      };
    }
    const claim = claimInvoiceSettlementIdempotent(signature.trim(), expected.invoiceId);
    return {
      kind: "CONFIRMED_RECEIPT" as const,
      signature: signature.trim(),
      invoiceId: expected.invoiceId,
      settled: claim.ok,
      verified: claim.ok,
      idempotentReplay: claim.idempotentReplay,
      expectedRecipient: expected.recipient,
      expectedMinLamports: expected.minLamports,
      actualLamports: match.actualLamports,
      payerMatched: match.payerMatched,
      invoiceRefMatched: true,
      windowMatched: true,
      matchError: claim.ok ? null : `Signature already settled against invoice ${claim.existingInvoiceId}.`,
      slot: parsedTx?.slot ?? null,
      err: null,
      network: "Solana Mainnet-Beta",
      checkedAtUtc: new Date().toISOString(),
    };
  });
}

export async function buildUnsignedSolActionTx(params: {
  payer: string;
  recipient: string;
  solAmount?: number;
  lamports?: number;
  memo?: string;
}): Promise<{ transaction: string; lamports: number; recipient: string; blockhash: string }> {
  let lamports: number;
  if (params.lamports !== undefined) {
    if (!Number.isSafeInteger(params.lamports) || params.lamports <= 0) {
      throw new Error("Transfer lamports must be a positive safe integer.");
    }
    lamports = params.lamports;
  } else {
    if (params.solAmount === undefined || !Number.isFinite(params.solAmount) || params.solAmount <= 0) {
      throw new Error("Transfer amount must be positive.");
    }
    lamports = Math.round(params.solAmount * LAMPORTS_PER_SOL);
    if (lamports <= 0) {
      throw new Error("Transfer amount is below 1 lamport.");
    }
  }
  const payerPubkey = new PublicKey(params.payer);
  const recipientPubkey = new PublicKey(params.recipient);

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
    return {
      transaction: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"),
      lamports,
      recipient: recipientPubkey.toBase58(),
      blockhash,
    };
  });
}
