import { describe, expect, it } from "vitest";
import { buildSolanaPayUri, computePaymentQuote } from "../src/lib/clearpay/pricing";
import { evaluateConsumerSafety } from "../src/lib/clearpay/safety";
import { formatFiat, SUPPORTED_CURRENCIES } from "../src/lib/clearpay/catalog";

const SAMPLE_PRICES = {
  "usd-coin": { usd: 1, eur: 0.92, try: 34.5, gbp: 0.79, usd_24h_change: 0.01 },
  solana: { usd: 75, eur: 69, try: 2587.5, gbp: 59.25, usd_24h_change: 2.4 },
  bonk: { usd: 0.00002, eur: 0.0000184, try: 0.00069, usd_24h_change: -1.5 },
};

describe("ClearPay Solana consumer pricing & safety", () => {
  it("supports 12 global local currencies with clean formatting", () => {
    expect(SUPPORTED_CURRENCIES.length).toBe(12);
    expect(formatFiat(45, "eur")).toBe("€45.00");
    expect(formatFiat(1500, "jpy")).toBe("¥1,500");
    expect(formatFiat(850, "try")).toBe("₺850.00");
  });

  it("converts local EUR checkout into exact USDC settlement and SOL pay amount", () => {
    const quote = computePaymentQuote({
      localAmount: 46,
      localCurrency: "eur",
      payTokenSymbol: "SOL",
      recipient: "2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm",
      label: "Lisbon Cafe",
      memo: "Coffee & Pastries",
      prices: SAMPLE_PRICES,
    });
    expect(quote.usdcReceiveAmount).toBe(50);
    expect(quote.payTokenAmount).toBeCloseTo(46 / 69, 3);
    expect(quote.solanaPayUri).toContain("solana:2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm?");
    expect(quote.plainEnglishSummary).toContain("€46.00");
    expect(quote.plainEnglishSummary).toContain("recipient receives");
    expect(quote.plainEnglishSummary).toContain("SOL");
    expect(quote.plainEnglishSummary).toContain("$50.00 USD ref");
  });

  it("uses live Jupiter ExactOut quote override when available", () => {
    const quote = computePaymentQuote({
      localAmount: 46,
      localCurrency: "eur",
      payTokenSymbol: "SOL",
      recipient: "2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm",
      prices: SAMPLE_PRICES,
      jupiterOverride: { inAmountUi: 0.6712, outUsdcUi: 50, priceImpactPct: 0.02 },
    });
    expect(quote.jupiterRouteUsed).toBe(true);
    expect(quote.payTokenAmount).toBe(0.6712);
    expect(quote.priceImpactPct).toBe(0.02);
  });

  it("builds standards-compliant Solana Pay URIs", () => {
    const uri = buildSolanaPayUri({
      recipient: "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg",
      amount: 12.5,
      splTokenMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      label: "Bakery",
      message: "Order #42",
    });
    expect(uri).toContain("solana:vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg?");
    expect(uri).toContain("amount=12.5");
    expect(uri).toContain("spl-token=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
  });

  it("classifies healthy liquid tokens as SAFE and risky unlocked thin tokens as DANGER", () => {
    const safe = evaluateConsumerSafety({
      mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
      name: "Bonk",
      symbol: "BONK",
      mintAuthority: "no",
      freezeAuthority: "no",
      isHoneypot: "no",
      gtScore: 72,
      topHoldersPctList: [10, 8, 5, 4, 3, 2, 2, 2, 1, 1],
      totalLiquidityUsd: 4_500_000,
    });
    expect(safe.verdict).toBe("SAFE");
    expect(safe.safetyScore).toBeGreaterThanOrEqual(85);

    const danger = evaluateConsumerSafety({
      mint: "RiskyMint1111111111111111111111111111111111",
      name: "RugCoin",
      symbol: "RUG",
      mintAuthority: "yes",
      freezeAuthority: "yes",
      isHoneypot: "no",
      gtScore: 18,
      topHoldersPctList: [45, 25, 15, 5],
      totalLiquidityUsd: 1_800,
    });
    expect(danger.verdict).toBe("DANGER");
    expect(danger.checks.filter((c) => c.status === "FAIL").length).toBeGreaterThanOrEqual(4);
  });
});

import { computeBillSplit, I18N_COPY } from "../src/lib/clearpay/split";

describe("ClearPay Group Bill Splitter & Global Multi-Language UI", () => {
  it("splits local currency bill with tip accurately into USDC and SOL per person", () => {
    const res = computeBillSplit({
      subtotalLocal: 100,
      tipPct: 10,
      names: ["Alex", "Maya", "Sam", "Deniz"],
      usdcPerLocal: 0.92,
      solPerLocal: 69,
    });
    expect(res.totalWithTipLocal).toBe(110);
    expect(res.perPersonLocal).toBe(27.5);
    expect(res.participants).toHaveLength(4);
    expect(res.perPersonUsdc).toBeCloseTo(29.89, 1);
  });

  it("provides localized consumer copy across EN, ES, TR, and PT", () => {
    expect(Object.keys(I18N_COPY)).toEqual(["en", "es", "tr", "pt"]);
    expect(I18N_COPY.tr.tabSplit).toContain("Hesap");
  });
});

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { SystemInstruction, Transaction } from "@solana/web3.js";
import { POST as blinkPayPost } from "../src/app/api/actions/pay/route";
import {
  buildUnsignedSolActionTx,
  claimInvoiceSettlementDurable,
  matchParsedSolTransfer,
  signBlinkQuote,
  verifyBlinkQuote,
} from "../src/lib/solana/tx";

describe("ClearPay Bill Split edge-case guards", () => {
  it("pads <2 participants cleanly so count and participants.length always match", () => {
    const res = computeBillSplit({
      subtotalLocal: 60,
      tipPct: 0,
      names: ["OnlyOne"],
      usdcPerLocal: 1,
      solPerLocal: 72,
    });
    expect(res.participants).toHaveLength(2);
    expect(res.perPersonLocal).toBe(30);
  });
});

describe("ClearPay fail-closed Solana Blink & transfer invariants", () => {
  it("rejects POST /api/actions/pay with missing or invalid recipient (produces no transaction)", async () => {
    const validPayer = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
    const reqMissingTo = new NextRequest("https://clearpay.94-237-97-125.sslip.io/api/actions/pay?amount=25", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ account: validPayer }),
    });
    const r1 = await blinkPayPost(reqMissingTo);
    expect(r1.status).toBe(400);
    const j1 = await r1.json();
    expect(j1.transaction).toBeUndefined();
    expect(j1.message).toContain("recipient");

    const reqBadTo = new NextRequest("https://clearpay.94-237-97-125.sslip.io/api/actions/pay?to=not-a-wallet&amount=25", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ account: validPayer }),
    });
    const r2 = await blinkPayPost(reqBadTo);
    expect(r2.status).toBe(400);
    expect((await r2.json()).transaction).toBeUndefined();
  });

  it("rejects missing/altered quote signatures (400) and expired signed quotes (409) on POST /api/actions/pay", async () => {
    const validPayer = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
    const validTo = "2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm";
    const inv1 = "CP-AABBCCDDEEFF";
    const now = Date.now();

    // Missing quoteSig -> 400
    const reqUnsigned = new NextRequest(
      `https://clearpay.94-237-97-125.sslip.io/api/actions/pay?invoiceId=${inv1}&to=${validTo}&amount=25&lamports=500000000&issuedAt=${now}&expiresAt=${now + 60_000}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: validPayer }),
      }
    );
    const rUnsigned = await blinkPayPost(reqUnsigned);
    expect(rUnsigned.status).toBe(400);
    expect((await rUnsigned.json()).transaction).toBeUndefined();

    // Tampered lamports against valid signature -> 400
    const validExp = now + 60_000;
    const realSig = signBlinkQuote({ invoiceId: inv1, to: validTo, currency: "eur", amount: 25, lamports: 500_000_000, issuedAt: now, expiresAt: validExp });
    expect(verifyBlinkQuote({ invoiceId: inv1, to: validTo, currency: "eur", amount: 25, lamports: 500_000_000, issuedAt: now, expiresAt: validExp, quoteSig: realSig })).toBe(true);
    expect(verifyBlinkQuote({ invoiceId: inv1, to: validTo, currency: "eur", amount: 25, lamports: 999_000_000, issuedAt: now, expiresAt: validExp, quoteSig: realSig })).toBe(false);

    const reqTampered = new NextRequest(
      `https://clearpay.94-237-97-125.sslip.io/api/actions/pay?invoiceId=${inv1}&to=${validTo}&currency=eur&amount=25&lamports=999000000&issuedAt=${now}&expiresAt=${validExp}&quoteSig=${realSig}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: validPayer }),
      }
    );
    const rTampered = await blinkPayPost(reqTampered);
    expect(rTampered.status).toBe(400);
    expect((await rTampered.json()).transaction).toBeUndefined();

    // Valid signature but expired timestamp -> 409
    const expiredSig = signBlinkQuote({ invoiceId: inv1, to: validTo, currency: "eur", amount: 25, lamports: 500_000_000, issuedAt: 500, expiresAt: 1000 });
    const reqExpired = new NextRequest(
      `https://clearpay.94-237-97-125.sslip.io/api/actions/pay?invoiceId=${inv1}&to=${validTo}&currency=eur&amount=25&lamports=500000000&issuedAt=500&expiresAt=1000&quoteSig=${expiredSig}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: validPayer }),
      }
    );
    const rExpired = await blinkPayPost(reqExpired);
    expect(rExpired.status).toBe(409);
    expect((await rExpired.json()).transaction).toBeUndefined();
  });

  it("fails closed in buildUnsignedSolActionTx when solAmount is zero or negative", async () => {
    await expect(
      buildUnsignedSolActionTx({
        payer: "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg",
        recipient: "2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm",
        solAmount: 0,
      })
    ).rejects.toThrow(/positive/i);
  });

  it("decodes built unsigned SystemProgram.transfer + bound invoice Memo transaction cleanly", async () => {
    const payer = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
    const recipient = "2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm";
    const exactLamports = 475_123_456;
    const built = await buildUnsignedSolActionTx({
      payer,
      recipient,
      lamports: exactLamports,
      memo: "ref=CP-AABBCCDDEEFF|Invoice #42",
    });
    const decodedTx = Transaction.from(Buffer.from(built.transaction, "base64"));
    const transfer = SystemInstruction.decodeTransfer(decodedTx.instructions[0]);
    expect(transfer.fromPubkey.toBase58()).toBe(payer);
    expect(transfer.toPubkey.toBase58()).toBe(recipient);
    expect(Number(transfer.lamports)).toBe(exactLamports);
    expect(decodedTx.instructions[1].data.toString("utf8")).toContain("ref=CP-AABBCCDDEEFF");
  });

  it("enforces canonical single invoiceId, exact chain-second window boundaries, and durable cross-worker replay protection", async () => {
    const expectedRecipient = "2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm";
    const payer = "4GQeEya6ZTwvXre4Br6ZfDyfe2WQMkcDz2QbkJZazVqS";
    const issuedAt = 1_797_000_000_000;
    const expiresAt = issuedAt + 120_000;
    const issuedAtSec = Math.floor(issuedAt / 1000);
    const expiresAtSec = Math.floor(expiresAt / 1000);

    const inv1 = "CP-111111111111";
    const inv2 = "CP-222222222222";

    const makeTx = (blockTime: number, memoInstructions: Array<{ program: string; parsed: string }>) => ({
      slot: 480000000,
      blockTime,
      meta: { err: null },
      transaction: {
        message: {
          instructions: [
            { program: "system", parsed: { type: "transfer", info: { source: payer, destination: expectedRecipient, lamports: 500_000_000 } } },
            ...memoInstructions,
          ],
        },
      },
    });

    const txForInv1 = makeTx(issuedAtSec, [{ program: "spl-memo", parsed: `ref=${inv1}|Cafe Sol` }]);
    const txAtExactEnd = makeTx(expiresAtSec, [{ program: "spl-memo", parsed: `ref=${inv1}|Cafe Sol` }]);
    const tx1sEarly = makeTx(issuedAtSec - 1, [{ program: "spl-memo", parsed: `ref=${inv1}|Cafe Sol` }]);
    const tx1sLate = makeTx(expiresAtSec + 1, [{ program: "spl-memo", parsed: `ref=${inv1}|Cafe Sol` }]);
    const txConflictingSameMemo = makeTx(issuedAtSec + 5, [{ program: "spl-memo", parsed: `ref=${inv1}|note ref=${inv2}` }]);
    const txTwoMemos = makeTx(issuedAtSec + 5, [
      { program: "spl-memo", parsed: `ref=${inv1}|A` },
      { program: "spl-memo", parsed: `ref=${inv2}|B` },
    ]);
    const txFreeTextNonPrefix = makeTx(issuedAtSec + 5, [{ program: "spl-memo", parsed: `Coffee note ref=${inv1}` }]);

    // Exact inclusive signed window [issuedAtSec, expiresAtSec] passes; 1s outside either boundary fails!
    expect(matchParsedSolTransfer(txForInv1, { invoiceId: inv1, recipient: expectedRecipient, minLamports: 500_000_000, issuedAt, expiresAt, expectedPayer: payer }).matched).toBe(true);
    expect(matchParsedSolTransfer(txAtExactEnd, { invoiceId: inv1, recipient: expectedRecipient, minLamports: 500_000_000, issuedAt, expiresAt, expectedPayer: payer }).matched).toBe(true);
    expect(matchParsedSolTransfer(tx1sEarly, { invoiceId: inv1, recipient: expectedRecipient, minLamports: 500_000_000, issuedAt, expiresAt }).matched).toBe(false);
    expect(matchParsedSolTransfer(tx1sLate, { invoiceId: inv1, recipient: expectedRecipient, minLamports: 500_000_000, issuedAt, expiresAt }).matched).toBe(false);

    // Rejects conflicting references, multi-memo ambiguity, non-prefix free text, and wrong invoiceId
    expect(matchParsedSolTransfer(txForInv1, { invoiceId: inv2, recipient: expectedRecipient, minLamports: 500_000_000, issuedAt, expiresAt }).matched).toBe(false);
    expect(matchParsedSolTransfer(txConflictingSameMemo, { invoiceId: inv1, recipient: expectedRecipient, minLamports: 500_000_000, issuedAt, expiresAt }).matched).toBe(false);
    expect(matchParsedSolTransfer(txConflictingSameMemo, { invoiceId: inv2, recipient: expectedRecipient, minLamports: 500_000_000, issuedAt, expiresAt }).matched).toBe(false);
    expect(matchParsedSolTransfer(txTwoMemos, { invoiceId: inv1, recipient: expectedRecipient, minLamports: 500_000_000, issuedAt, expiresAt }).matched).toBe(false);
    expect(matchParsedSolTransfer(txFreeTextNonPrefix, { invoiceId: inv1, recipient: expectedRecipient, minLamports: 500_000_000, issuedAt, expiresAt }).matched).toBe(false);

    // Durable ACID SQLite WAL tests across independent OS processes:
    // 1. Interrupted uncommitted claim leaves signature claimable
    // 2. Concurrent independent OS processes racing on competing invoices -> strictly 1 winner
    // 3. Fresh process after restart -> winner retry is idempotent, competing invoice rejected
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "clearpay-sqlite-"));
    const dbPath = path.join(tmpDir, "settlements.sqlite");
    const workerScript = `
      const { DatabaseSync } = require("node:sqlite");
      const [mode, dbPath, sig, inv] = process.argv.slice(1);
      const db = new DatabaseSync(dbPath);
      db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS settlements (signature TEXT PRIMARY KEY, invoice_id TEXT NOT NULL, settled_at_utc TEXT NOT NULL);");
      if (mode === "crash_uncommitted") {
        db.exec("BEGIN IMMEDIATE");
        db.prepare("INSERT OR IGNORE INTO settlements (signature, invoice_id, settled_at_utc) VALUES (?, ?, ?)").run(sig, inv, new Date().toISOString());
        // Simulate abrupt process crash BEFORE COMMIT
        process.exit(42);
      }
      db.exec("BEGIN IMMEDIATE");
      const ins = db.prepare("INSERT OR IGNORE INTO settlements (signature, invoice_id, settled_at_utc) VALUES (?, ?, ?)").run(sig, inv, new Date().toISOString());
      const row = db.prepare("SELECT invoice_id FROM settlements WHERE signature = ?").get(sig);
      db.exec("COMMIT");
      db.close();
      const inserted = Number(ins.changes) > 0;
      const existingInvoiceId = row ? row.invoice_id : null;
      console.log(JSON.stringify({ ok: inserted || existingInvoiceId === inv, idempotentReplay: !inserted && existingInvoiceId === inv, existingInvoiceId }));
    `;
    try {
      const sigCrash = "5SigCrashRecovery11111111111111111111111111111111111111111111111111111";
      // Independent process 1 inserts inside BEGIN IMMEDIATE and crashes without COMMIT
      const crashed = spawnSync(process.execPath, ["-e", workerScript, "crash_uncommitted", dbPath, sigCrash, inv1], { encoding: "utf8" });
      expect(crashed.status).toBe(42);
      // Interrupted uncommitted claim MUST leave signature claimable by a fresh process/caller!
      expect(claimInvoiceSettlementDurable(sigCrash, inv1, dbPath)).toMatchObject({ ok: true, idempotentReplay: false });

      // Independent concurrent OS processes racing on competing invoices for sigRace
      const sigRace = "5SigConcurrentRace1111111111111111111111111111111111111111111111111111";
      const runChild = (inv: string) =>
        new Promise<{ ok: boolean; idempotentReplay: boolean; existingInvoiceId: string }>((resolve, reject) => {
          const child = spawn(process.execPath, ["-e", workerScript, "claim", dbPath, sigRace, inv]);
          let out = "";
          let err = "";
          child.stdout.on("data", (d) => (out += d));
          child.stderr.on("data", (d) => (err += d));
          child.on("close", (code) => (code === 0 ? resolve(JSON.parse(out)) : reject(new Error(err || `exit ${code}`))));
        });
      const [r1, r2] = await Promise.all([runChild(inv1), runChild(inv2)]);
      expect(r1.ok !== r2.ok).toBe(true);
      const winnerInv = r1.ok ? inv1 : inv2;
      const loserInv = r1.ok ? inv2 : inv1;

      // Fresh independent OS processes simulating post-restart retries against same SQLite DB
      const replayWin = await runChild(winnerInv);
      const replayLose = await runChild(loserInv);
      expect(replayWin).toMatchObject({ ok: true, idempotentReplay: true, existingInvoiceId: winnerInv });
      expect(replayLose).toMatchObject({ ok: false, existingInvoiceId: winnerInv });

      // Legacy per-signature .json cutover migration test:
      // Seed a legacy claim -> after upgrade to SQLite, original invoice is idempotentReplay:true & competing invoice is rejected!
      const migDir = fs.mkdtempSync(path.join(os.tmpdir(), "clearpay-mig-"));
      try {
        const legacySig = "5SigLegacyCutover1111111111111111111111111111111111111111111111111111";
        fs.writeFileSync(
          path.join(migDir, "legacy-claim.json"),
          JSON.stringify({ signature: legacySig, invoiceId: inv1, settledAtUtc: "2026-12-11T17:00:00Z" }),
          "utf8"
        );
        const migDb = path.join(migDir, "settlements.sqlite");
        expect(claimInvoiceSettlementDurable(legacySig, inv1, migDb)).toMatchObject({
          ok: true,
          idempotentReplay: true,
          existingInvoiceId: inv1,
        });
        expect(claimInvoiceSettlementDurable(legacySig, inv2, migDb)).toMatchObject({
          ok: false,
          existingInvoiceId: inv1,
        });
        // Unreadable/corrupt legacy record MUST fail closed (never silently ignored)
        fs.writeFileSync(path.join(migDir, "corrupt.json"), "{not-valid-json", "utf8");
        expect(() => claimInvoiceSettlementDurable(legacySig, inv1, migDb)).toThrow(/Unreadable legacy settlement record/i);
      } finally {
        fs.rmSync(migDir, { recursive: true, force: true });
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
