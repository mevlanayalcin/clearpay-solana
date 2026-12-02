"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  QrCode,
  Receipt,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wallet,
  XCircle,
} from "lucide-react";
import {
  formatFiat,
  PAY_TOKENS,
  SUPPORTED_CURRENCIES,
} from "@/lib/clearpay/catalog";
import type { PaymentQuote } from "@/lib/clearpay/pricing";
import type { TokenSafetyReport } from "@/lib/clearpay/safety";

type TabId = "pay" | "request" | "safety";

interface MainnetVerifyResult {
  verified: boolean;
  network: string;
  slot: number;
  blockhash: string;
  feeLamports: number;
  feeSol: number;
  checkedAtUtc: string;
}

interface WalletHolding {
  mint: string;
  symbol: string;
  name: string;
  amount: number;
  valueUsd: number;
}

const DEFAULT_RECIPIENT = "2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm";
const SAMPLE_CONSUMER_WALLET = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";

const QUICK_PRESETS = [
  { label: "Lisbon Coffee & Pastry", currency: "eur", amount: 14.5, memo: "2x Flat White + Pastel de Nata" },
  { label: "Dinner Split with Friends", currency: "usd", amount: 48, memo: "Friday dinner split (4 people)" },
  { label: "Istanbul Freelance Invoice", currency: "try", amount: 1850, memo: "Logo & social banner design" },
  { label: "London Train Ticket Share", currency: "gbp", amount: 32, memo: "Airport express share" },
];

export function ClearPayApp({
  initialParams,
}: {
  initialParams?: {
    to?: string;
    currency?: string;
    amount?: number;
    label?: string;
    memo?: string;
  };
}) {
  const { publicKey } = useWallet();
  const [tab, setTab] = useState<TabId>("pay");

  // Payment / Request state
  const [currency, setCurrency] = useState(initialParams?.currency || "eur");
  const [amountInput, setAmountInput] = useState(String(initialParams?.amount ?? 45));
  const [recipient, setRecipient] = useState(initialParams?.to || DEFAULT_RECIPIENT);
  const [shopLabel, setShopLabel] = useState(initialParams?.label || "Cafe Sol Lisboa");
  const [memo, setMemo] = useState(initialParams?.memo || "Dinner split & drinks");
  const [payToken, setPayToken] = useState("SOL");

  // Live quote + QR
  const [quote, setQuote] = useState<PaymentQuote | null>(null);
  const [qrSvg, setQrSvg] = useState<string>("");
  const [quoteUpdatedAt, setQuoteUpdatedAt] = useState<string>("");
  const [loadingQuote, setLoadingQuote] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  // Mainnet fee/route check + consumer receipt
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<MainnetVerifyResult | null>(null);

  // Connected or preview consumer wallet balances
  const [walletHoldings, setWalletHoldings] = useState<WalletHolding[]>([]);
  const [walletTotalUsd, setWalletTotalUsd] = useState<number | null>(null);
  const [loadingWallet, setLoadingWallet] = useState(false);

  // Safety shield state
  const [safetyQuery, setSafetyQuery] = useState("BONK");
  const [safetyReport, setSafetyReport] = useState<TokenSafetyReport | null>(null);
  const [loadingSafety, setLoadingSafety] = useState(false);
  const [safetyError, setSafetyError] = useState<string | null>(null);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [originUrl, setOriginUrl] = useState("https://clearpay.213-182-213-210.sslip.io");

  useEffect(() => {
    if (typeof window !== "undefined") setOriginUrl(window.location.origin);
  }, []);

  async function refreshQuote(overrides?: {
    amount?: number;
    curr?: string;
    token?: string;
    to?: string;
    lbl?: string;
    mm?: string;
  }) {
    const amt = overrides?.amount ?? Number(amountInput);
    if (!Number.isFinite(amt) || amt <= 0) return;
    setLoadingQuote(true);
    setQuoteError(null);
    setVerifyResult(null);
    try {
      const res = await fetch("/api/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          localAmount: amt,
          localCurrency: overrides?.curr ?? currency,
          payToken: overrides?.token ?? payToken,
          recipient: overrides?.to ?? recipient,
          label: overrides?.lbl ?? shopLabel,
          memo: overrides?.mm ?? memo,
        }),
      });
      const data = (await res.json()) as {
        quote?: PaymentQuote;
        qrSvg?: string;
        fetchedAt?: string;
        error?: string;
      };
      if (!res.ok || !data.quote) {
        setQuoteError(data.error || "Unable to update live rate");
      } else {
        setQuote(data.quote);
        setQrSvg(data.qrSvg || "");
        setQuoteUpdatedAt(data.fetchedAt || new Date().toISOString());
      }
    } catch {
      setQuoteError("Could not reach live pricing service.");
    } finally {
      setLoadingQuote(false);
    }
  }

  // Initial load of quote + BONK safety check
  useEffect(() => {
    void refreshQuote();
    void runSafetyCheck("BONK");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-load wallet tokens when wallet connects
  useEffect(() => {
    if (publicKey) {
      void loadWalletHoldings(publicKey.toBase58());
    }
  }, [publicKey]);

  async function loadWalletHoldings(addr: string) {
    setLoadingWallet(true);
    try {
      const res = await fetch(`/api/wallet-tokens?address=${encodeURIComponent(addr)}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const json = (await res.json()) as { totalValueUsd: number; holdings: WalletHolding[] };
        setWalletHoldings(json.holdings || []);
        setWalletTotalUsd(json.totalValueUsd ?? 0);
      }
    } finally {
      setLoadingWallet(false);
    }
  }

  async function verifyOnSolana() {
    if (!quote) return;
    setVerifying(true);
    try {
      const solEst = quote.payToken.symbol === "SOL" ? quote.payTokenAmount : Math.max(0.01, quote.usdEquivalent / 75);
      const res = await fetch("/api/verify-tx", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipient,
          solAmount: solEst,
          memo: `${shopLabel}: ${memo}`,
        }),
      });
      if (res.ok) {
        setVerifyResult((await res.json()) as MainnetVerifyResult);
      }
    } finally {
      setVerifying(false);
    }
  }

  async function runSafetyCheck(queryOrMode: string, isFreshRisky = false) {
    setLoadingSafety(true);
    setSafetyError(null);
    try {
      const url = isFreshRisky
        ? "/api/safety?mode=fresh-risky"
        : `/api/safety?query=${encodeURIComponent(queryOrMode.trim())}`;
      const res = await fetch(url, { cache: "no-store" });
      const data = (await res.json()) as { report?: TokenSafetyReport; error?: string };
      if (!res.ok || !data.report) {
        setSafetyError(data.error || "Could not inspect that coin");
      } else {
        setSafetyReport(data.report);
        if (isFreshRisky) setSafetyQuery(data.report.symbol);
      }
    } catch {
      setSafetyError("Connection error while checking coin safety.");
    } finally {
      setLoadingSafety(false);
    }
  }

  function copy(key: string, value: string) {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(value);
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 2000);
  }

  const shareableCheckoutLink = useMemo(() => {
    const q = new URLSearchParams({
      to: recipient,
      currency,
      amount: amountInput,
      label: shopLabel,
      memo,
    });
    return `${originUrl}/pay?${q.toString()}`;
  }, [originUrl, recipient, currency, amountInput, shopLabel, memo]);

  const blinkUrl = useMemo(() => {
    const q = new URLSearchParams({
      to: recipient,
      currency,
      amount: amountInput,
      label: shopLabel,
      memo,
    });
    return `${originUrl}/api/actions/pay?${q.toString()}`;
  }, [originUrl, recipient, currency, amountInput, shopLabel, memo]);

  const parsedAmount = Math.max(0.01, Number(amountInput) || 0.01);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      {/* Friendly Consumer Navigation Header */}
      <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
              <CreditCard className="h-5 w-5" />
            </div>
            <div>
              <span className="text-lg font-bold tracking-tight text-slate-900">
                ClearPay <span className="text-emerald-600">Solana</span>
              </span>
              <p className="text-[11px] text-slate-500">
                Local-currency checkout &amp; plain-English safety checks
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 sm:inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              Live CoinGecko FX
            </span>
            <WalletMultiButton />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-7">
        {/* Clean Hero & Consumer Mode Switcher */}
        <section className="mb-7 text-center">
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
            Pay in your currency. Zero crypto jargon.
          </h1>
          <p className="mx-auto mt-2 max-w-2xl text-sm text-slate-600 sm:text-base">
            See every price in Euros, Dollars, Pounds, or Lira. Pay with any liquid Solana coin
            while the recipient gets steady digital dollars — and check unfamiliar coins before you
            ever click send.
          </p>

          {/* Segmented 3-Pill Switcher */}
          <div className="mt-5 inline-flex flex-wrap justify-center gap-1.5 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xs">
            {(
              [
                { id: "pay", label: "Pay Someone", icon: CreditCard },
                { id: "request", label: "Request Payment & QR", icon: QrCode },
                { id: "safety", label: "Check Coin Safety", icon: ShieldCheck },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
                    active
                      ? "bg-slate-900 text-white shadow-xs"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* TAB 1: PAY SOMEONE (ZERO-JARGON CHECKOUT) */}
        {tab === "pay" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left Checkout Card */}
            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                    Step 1 · Payment Amount
                  </span>
                  <h2 className="text-xl font-bold text-slate-900">{shopLabel}</h2>
                  <p className="text-xs text-slate-500">{memo}</p>
                </div>
                <button
                  onClick={() => refreshQuote()}
                  disabled={loadingQuote}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingQuote ? "animate-spin" : ""}`} />
                  Update rate
                </button>
              </div>

              {/* Quick Everyday Examples */}
              <div className="mt-4 flex flex-wrap gap-1.5">
                {QUICK_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    onClick={() => {
                      setShopLabel(p.label);
                      setCurrency(p.currency);
                      setAmountInput(String(p.amount));
                      setMemo(p.memo);
                      void refreshQuote({
                        amount: p.amount,
                        curr: p.currency,
                        lbl: p.label,
                        mm: p.memo,
                      });
                    }}
                    className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700 transition hover:border-emerald-500 hover:bg-emerald-50 hover:text-emerald-800"
                  >
                    {p.label} ({formatFiat(p.amount, p.currency)})
                  </button>
                ))}
              </div>

              {/* Local Currency & Amount Picker */}
              <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-12">
                <div className="sm:col-span-5">
                  <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                    Your local currency
                  </label>
                  <select
                    value={currency}
                    onChange={(e) => {
                      setCurrency(e.target.value);
                      void refreshQuote({ curr: e.target.value });
                    }}
                    className="h-12 w-full rounded-2xl border border-slate-300 bg-slate-50 px-3.5 text-sm font-semibold text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
                  >
                    {SUPPORTED_CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.flag} {c.code.toUpperCase()} — {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-7">
                  <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                    Amount to pay
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min="0.5"
                      step="0.5"
                      value={amountInput}
                      onChange={(e) => setAmountInput(e.target.value)}
                      onBlur={() => refreshQuote()}
                      className="tabular h-12 flex-1 rounded-2xl border border-slate-300 bg-slate-50 px-4 text-xl font-bold text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
                    />
                    <button
                      onClick={() => refreshQuote()}
                      className="h-12 rounded-2xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800"
                    >
                      Calculate
                    </button>
                  </div>
                </div>
              </div>

              {/* Step 2: Choose Coin to Pay With */}
              <div className="mt-6">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                    Step 2 · Choose how you want to pay
                  </span>
                  <button
                    onClick={() =>
                      loadWalletHoldings(publicKey ? publicKey.toBase58() : SAMPLE_CONSUMER_WALLET)
                    }
                    disabled={loadingWallet}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
                  >
                    <Wallet className="h-3.5 w-3.5" />
                    {loadingWallet
                      ? "Reading wallet…"
                      : publicKey
                        ? "Refresh my balances"
                        : "Preview sample wallet ($130)"}
                  </button>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {PAY_TOKENS.map((t) => {
                    const selected = payToken === t.symbol;
                    const held = walletHoldings.find(
                      (h) => h.symbol.toUpperCase() === t.symbol.toUpperCase()
                    );
                    return (
                      <button
                        key={t.symbol}
                        onClick={() => {
                          setPayToken(t.symbol);
                          void refreshQuote({ token: t.symbol });
                        }}
                        className={`rounded-2xl border p-3 text-left transition ${
                          selected
                            ? "border-emerald-600 bg-emerald-50/70 ring-2 ring-emerald-500/20"
                            : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold text-slate-900">{t.symbol}</span>
                          {selected && <CheckCircle2 className="h-4 w-4 text-emerald-600" />}
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500">{t.tagline}</p>
                        {held && (
                          <p className="tabular mt-1.5 text-[11px] font-semibold text-emerald-700">
                            In wallet: ${held.valueUsd.toFixed(2)}
                          </p>
                        )}
                      </button>
                    );
                  })}
                </div>

                {walletTotalUsd !== null && (
                  <div className="mt-3 rounded-xl bg-slate-50 px-3.5 py-2 text-xs text-slate-600">
                    Wallet preview loaded via CoinGecko:{" "}
                    <strong className="tabular text-slate-900">
                      ${walletTotalUsd.toFixed(2)}
                    </strong>{" "}
                    across {walletHoldings.length} liquid balances (
                    {walletHoldings
                      .slice(0, 3)
                      .map((h) => `${h.symbol} $${h.valueUsd.toFixed(2)}`)
                      .join(", ")}
                    ).
                  </div>
                )}
              </div>

              {quoteError && (
                <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
                  {quoteError}
                </div>
              )}
            </div>

            {/* Right Summary, Live Quote & Solana Mainnet Receipt Card */}
            <div className="flex flex-col justify-between rounded-3xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-5">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                  Step 3 · Plain-English Summary
                </span>

                {quote ? (
                  <div className="mt-3 space-y-4">
                    <div className="rounded-2xl bg-slate-900 p-4 text-white">
                      <div className="flex items-baseline justify-between">
                        <span className="text-xs text-slate-300">You pay</span>
                        <span className="tabular text-xs text-emerald-300">
                          {formatFiat(quote.localAmount, quote.localCurrency)}
                        </span>
                      </div>
                      <div className="tabular mt-1 text-3xl font-extrabold">
                        {quote.payTokenAmount >= 1000
                          ? quote.payTokenAmount.toLocaleString("en-US", {
                              maximumFractionDigits: 0,
                            })
                          : quote.payTokenAmount}{" "}
                        <span className="text-emerald-400">{quote.payToken.symbol}</span>
                      </div>
                      <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-2.5 text-xs text-slate-300">
                        <span>Recipient gets steady dollars</span>
                        <strong className="tabular text-white">
                          ${quote.usdcReceiveAmount.toFixed(2)} USDC
                        </strong>
                      </div>
                    </div>

                    <p className="rounded-2xl bg-emerald-50/80 px-4 py-3 text-xs leading-relaxed text-emerald-950">
                      {quote.plainEnglishSummary}
                    </p>

                    <div className="space-y-2 rounded-2xl border border-slate-100 bg-slate-50 p-3.5 text-xs">
                      <div className="flex justify-between">
                        <span className="text-slate-500">Live rate (CoinGecko)</span>
                        <span className="tabular font-semibold text-slate-900">
                          1 {quote.payToken.symbol} ={" "}
                          {formatFiat(quote.payTokenUnitPriceLocal, quote.localCurrency)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Conversion path</span>
                        <span className="font-semibold text-slate-900">
                          {quote.payToken.symbol === "USDC"
                            ? "Direct digital dollar transfer"
                            : quote.jupiterRouteUsed
                              ? `Auto-converted via Jupiter (${quote.priceImpactPct}% price impact)`
                              : "Live CoinGecko spot rate"}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Network fee</span>
                        <span className="tabular font-semibold text-emerald-700">
                          &lt; $0.01 (~1 second arrival)
                        </span>
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="space-y-2.5 pt-1">
                      <button
                        onClick={verifyOnSolana}
                        disabled={verifying}
                        className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
                      >
                        <Receipt className="h-4 w-4" />
                        {verifying
                          ? "Checking Solana network…"
                          : `Verify ${formatFiat(quote.localAmount, quote.localCurrency)} Payment on Solana`}
                      </button>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          onClick={() => setTab("request")}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <QrCode className="h-3.5 w-3.5" /> Show Scan QR
                        </button>
                        <button
                          onClick={() => {
                            setTab("safety");
                            setSafetyQuery(quote.payToken.symbol);
                            void runSafetyCheck(quote.payToken.symbol);
                          }}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" /> Safety Check
                        </button>
                      </div>
                    </div>

                    {/* Verified Mainnet Receipt Card */}
                    {verifyResult && (
                      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs">
                        <div className="flex items-center gap-2 font-bold text-emerald-900">
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                          Verified Ready on Solana Mainnet
                        </div>
                        <div className="tabular mt-2 space-y-1 text-emerald-900/80">
                          <div>
                            Exact Solana network fee:{" "}
                            <strong>
                              {verifyResult.feeSol} SOL ({verifyResult.feeLamports} lamports — less
                              than 1 cent)
                            </strong>
                          </div>
                          <div>
                            Confirmed network block: <strong>#{verifyResult.slot.toLocaleString()}</strong>
                          </div>
                          <div className="truncate">
                            Fresh receipt token: <code>{verifyResult.blockhash}</code>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="mt-6 rounded-2xl bg-slate-50 p-6 text-center text-sm text-slate-500">
                    Fetching live local currency rates from CoinGecko…
                  </div>
                )}
              </div>

              {quoteUpdatedAt && (
                <p className="mt-4 text-center text-[11px] text-slate-400">
                  Rates refreshed {quoteUpdatedAt.slice(11, 19)} UTC · Data by CoinGecko API
                </p>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: REQUEST PAYMENT & SCANNABLE SOLANA PAY QR + BLINK */}
        {tab === "request" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-6">
              <span className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                Create a Payment Request
              </span>
              <h2 className="mt-1 text-xl font-bold text-slate-900">
                Ask for money in your own currency
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Perfect for splitting dinner, freelancer invoices, or a local coffee shop counter.
              </p>

              <div className="mt-5 space-y-4">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Your name or shop name
                  </label>
                  <input
                    type="text"
                    value={shopLabel}
                    onChange={(e) => setShopLabel(e.target.value)}
                    className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-sm focus:border-emerald-600 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      Currency
                    </label>
                    <select
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value)}
                      className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm font-semibold"
                    >
                      {SUPPORTED_CURRENCIES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.flag} {c.code.toUpperCase()} ({c.symbol.trim()})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      Amount
                    </label>
                    <input
                      type="number"
                      min="0.5"
                      step="0.5"
                      value={amountInput}
                      onChange={(e) => setAmountInput(e.target.value)}
                      className="tabular h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-sm font-bold"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    What is this payment for?
                  </label>
                  <input
                    type="text"
                    value={memo}
                    onChange={(e) => setMemo(e.target.value)}
                    className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-sm focus:border-emerald-600 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Solana address to receive funds
                  </label>
                  <input
                    type="text"
                    value={recipient}
                    onChange={(e) => setRecipient(e.target.value)}
                    className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 font-mono text-xs focus:border-emerald-600 focus:bg-white focus:outline-none"
                  />
                </div>

                <button
                  onClick={() => refreshQuote()}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-slate-900 px-5 py-3 text-sm font-bold text-white hover:bg-slate-800"
                >
                  <Sparkles className="h-4 w-4 text-emerald-400" />
                  Generate Live Solana Pay QR &amp; Shareable Link
                </button>
              </div>
            </div>

            {/* Live QR & Shareable Links */}
            <div className="flex flex-col items-center justify-between rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-sm lg:col-span-6">
              <div>
                <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                  Scan with Phantom, Solflare, or Backpack Mobile
                </span>
                <h3 className="mt-3 text-2xl font-extrabold text-slate-900">
                  {formatFiat(parsedAmount, currency)}
                </h3>
                <p className="text-sm font-medium text-slate-600">
                  {shopLabel} · {memo}
                </p>
                {quote && (
                  <p className="tabular mt-1 text-xs text-slate-500">
                    Equals {quote.payTokenAmount} {quote.payToken.symbol} (${quote.usdcReceiveAmount.toFixed(2)} USDC)
                  </p>
                )}
              </div>

              <div className="my-5 rounded-3xl border-2 border-slate-900 bg-white p-4 shadow-sm">
                {qrSvg ? (
                  <div
                    className="h-[220px] w-[220px]"
                    dangerouslySetInnerHTML={{ __html: qrSvg }}
                  />
                ) : (
                  <div className="flex h-[220px] w-[220px] items-center justify-center text-xs text-slate-400">
                    Generating QR…
                  </div>
                )}
              </div>

              <div className="w-full space-y-2.5 text-left">
                <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase text-slate-500">
                      Shareable Checkout Link
                    </div>
                    <div className="truncate font-mono text-xs text-slate-800">
                      {shareableCheckoutLink}
                    </div>
                  </div>
                  <button
                    onClick={() => copy("checkout-link", shareableCheckoutLink)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    {copiedKey === "checkout-link" ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedKey === "checkout-link" ? "Copied" : "Copy"}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase text-slate-500">
                      Solana Action / Blink Endpoint
                    </div>
                    <div className="truncate font-mono text-xs text-slate-800">{blinkUrl}</div>
                  </div>
                  <button
                    onClick={() => copy("blink-link", blinkUrl)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800"
                  >
                    {copiedKey === "blink-link" ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedKey === "blink-link" ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: 1-TAP PLAIN-ENGLISH TOKEN SAFETY SHIELD */}
        {tab === "safety" && (
          <div className="space-y-6">
            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                    1-Tap Plain-English Protection
                  </span>
                  <h2 className="mt-1 text-2xl font-bold text-slate-900">
                    Is this Solana coin safe to accept or buy?
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    We translate raw CoinGecko on-chain contract permissions, holder concentration,
                    and market liquidity into five clear human questions.
                  </p>
                </div>
              </div>

              {/* Search Bar + 1-Tap Consumer Presets */}
              <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-4 top-3.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={safetyQuery}
                    onChange={(e) => setSafetyQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void runSafetyCheck(safetyQuery);
                    }}
                    placeholder="Type a coin name (BONK, JUP, USDC) or paste any Solana token address…"
                    className="h-12 w-full rounded-2xl border border-slate-300 bg-slate-50 pl-11 pr-4 text-sm focus:border-emerald-600 focus:bg-white focus:outline-none"
                  />
                </div>
                <button
                  onClick={() => runSafetyCheck(safetyQuery)}
                  disabled={loadingSafety}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl bg-slate-900 px-6 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  {loadingSafety ? "Checking…" : "Check Safety"}
                </button>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-500">Try a live coin:</span>
                {["USDC", "BONK", "JUP", "WIF"].map((sym) => (
                  <button
                    key={sym}
                    onClick={() => {
                      setSafetyQuery(sym);
                      void runSafetyCheck(sym);
                    }}
                    className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 hover:border-emerald-500 hover:bg-emerald-50"
                  >
                    {sym}
                  </button>
                ))}
                <button
                  onClick={() => runSafetyCheck("", true)}
                  className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Test a Live Brand-New High-Risk Coin
                </button>
              </div>

              {safetyError && (
                <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  {safetyError}
                </div>
              )}

              {/* Plain-English Traffic-Light Safety Report */}
              {safetyReport && (
                <div className="mt-6 space-y-5">
                  <div
                    className={`rounded-2xl border p-5 ${
                      safetyReport.verdict === "SAFE"
                        ? "border-emerald-200 bg-emerald-50"
                        : safetyReport.verdict === "CAUTION"
                          ? "border-amber-200 bg-amber-50"
                          : "border-red-200 bg-red-50"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="flex items-start gap-3">
                        {safetyReport.verdict === "SAFE" ? (
                          <ShieldCheck className="mt-0.5 h-8 w-8 shrink-0 text-emerald-600" />
                        ) : safetyReport.verdict === "CAUTION" ? (
                          <AlertTriangle className="mt-0.5 h-8 w-8 shrink-0 text-amber-600" />
                        ) : (
                          <ShieldAlert className="mt-0.5 h-8 w-8 shrink-0 text-red-600" />
                        )}
                        <div>
                          <div className="flex items-center gap-2">
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold uppercase ${
                                safetyReport.verdict === "SAFE"
                                  ? "bg-emerald-600 text-white"
                                  : safetyReport.verdict === "CAUTION"
                                    ? "bg-amber-600 text-white"
                                    : "bg-red-600 text-white"
                              }`}
                            >
                              {safetyReport.verdict === "SAFE"
                                ? "Safe for Everyday Use"
                                : safetyReport.verdict === "CAUTION"
                                  ? "Use Caution"
                                  : "High Risk — Avoid"}
                            </span>
                            <span className="text-xs font-semibold text-slate-600">
                              Score {safetyReport.safetyScore} / 100
                            </span>
                          </div>
                          <h3 className="mt-1.5 text-xl font-bold text-slate-900">
                            {safetyReport.headline}
                          </h3>
                          <p className="mt-0.5 text-sm text-slate-700">{safetyReport.summary}</p>
                        </div>
                      </div>
                      <a
                        href={`https://solscan.io/token/${safetyReport.mint}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                      >
                        View on Solscan <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </div>

                  {/* 5 Clear Human Questions */}
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {safetyReport.checks.map((chk) => (
                      <div
                        key={chk.id}
                        className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-500">
                            {chk.question}
                          </span>
                          {chk.status === "PASS" ? (
                            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                          ) : chk.status === "WARN" ? (
                            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-500" />
                          ) : (
                            <XCircle className="h-5 w-5 shrink-0 text-red-600" />
                          )}
                        </div>
                        <p className="mt-1.5 text-base font-bold text-slate-900">
                          {chk.plainAnswer}
                        </p>
                        <p className="mt-1 text-xs leading-relaxed text-slate-600">{chk.detail}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Consumer Footer with CoinGecko Attribution */}
      <footer className="mt-12 border-t border-slate-200 bg-white py-6">
        <div className="mx-auto flex max-w-5xl flex-col justify-between gap-2 px-4 text-xs text-slate-500 sm:flex-row sm:items-center">
          <div className="flex items-center gap-1.5 font-medium text-slate-700">
            <CreditCard className="h-4 w-4 text-emerald-600" />
            ClearPay Solana · Built for Long Tail: a CoinGecko API Hackathon on Solana (Consumer Apps Track)
          </div>
          <div className="flex items-center gap-3">
            <span>
              Live prices &amp; safety powered by{" "}
              <a
                href="https://www.coingecko.com/en/api"
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-slate-800 underline"
              >
                CoinGecko API
              </a>
            </span>
            <ArrowRight className="h-3 w-3" />
            <span>Solana Pay &amp; Blinks</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
