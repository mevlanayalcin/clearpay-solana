export interface SplitParticipant {
  name: string;
  localShare: number;
  usdcShare: number;
  solShare: number;
}

export interface BillSplitResult {
  subtotalLocal: number;
  tipPct: number;
  totalWithTipLocal: number;
  perPersonLocal: number;
  perPersonUsdc: number;
  perPersonSol: number;
  participants: SplitParticipant[];
}

export const FALLBACK_FX_PER_USD: Record<string, number> = {
  usd: 1,
  eur: 0.92,
  gbp: 0.79,
  try: 35.0,
  cad: 1.4,
  aud: 1.54,
  chf: 0.88,
  jpy: 154,
  myr: 4.45,
  php: 58.5,
  inr: 84.5,
  ngn: 1600,
};

export function computeBillSplit(params: {
  subtotalLocal: number;
  tipPct: number;
  names: string[];
  usdcPerLocal: number;
  solPerLocal: number;
}): BillSplitResult {
  const safeSub = Math.max(0.5, Number.isFinite(params.subtotalLocal) ? params.subtotalLocal : 1);
  const safeTip = Math.max(0, Math.min(50, Number(params.tipPct) || 0));
  const cleanNames = params.names
    .map((n, i) => n.trim() || `Friend ${i + 1}`)
    .slice(0, 8);
  while (cleanNames.length < 2) {
    cleanNames.push(`Friend ${cleanNames.length + 1}`);
  }

  const count = cleanNames.length;
  const usdcRate = params.usdcPerLocal > 0 ? params.usdcPerLocal : 1;
  const solRate = params.solPerLocal > 0 ? params.solPerLocal : 70;

  const totalWithTipLocal = Number((safeSub * (1 + safeTip / 100)).toFixed(2));
  const perPersonLocal = Number((totalWithTipLocal / count).toFixed(2));
  const perPersonUsdc = Number((perPersonLocal / usdcRate).toFixed(2));
  const perPersonSol = Number((perPersonLocal / solRate).toFixed(4));

  const participants: SplitParticipant[] = cleanNames.map((name) => ({
    name,
    localShare: perPersonLocal,
    usdcShare: perPersonUsdc,
    solShare: perPersonSol,
  }));

  return {
    subtotalLocal: Number(safeSub.toFixed(2)),
    tipPct: safeTip,
    totalWithTipLocal,
    perPersonLocal,
    perPersonUsdc,
    perPersonSol,
    participants,
  };
}

export type LangCode = "en" | "es" | "tr" | "pt";

export const I18N_COPY: Record<
  LangCode,
  {
    heroTitle: string;
    heroSub: string;
    tabPay: string;
    tabSplit: string;
    tabRequest: string;
    tabSafety: string;
    step1: string;
    step2: string;
    step3: string;
    localCurrencyLabel: string;
    amountToPayLabel: string;
    calculateBtn: string;
    youPayLabel: string;
    recipientGetsLabel: string;
    verifyBtnPrefix: string;
    splitTitle: string;
    splitSub: string;
    eachFriendPays: string;
    requestTitle: string;
    requestSub: string;
    safetyTitle: string;
    safetySub: string;
    checkSafetyBtn: string;
    downloadReceipt: string;
  }
> = {
  en: {
    heroTitle: "Pay in your currency. Zero crypto jargon.",
    heroSub:
      "See every price in Euros, Dollars, Pounds, or Lira. Pay or split bills with any liquid Solana coin while the recipient gets steady digital dollars.",
    tabPay: "Pay Someone",
    tabSplit: "Split a Bill",
    tabRequest: "Request & QR",
    tabSafety: "Check Coin Safety",
    step1: "Step 1 · Payment Amount",
    step2: "Step 2 · Choose how you want to pay",
    step3: "Step 3 · Plain-English Summary",
    localCurrencyLabel: "Your local currency",
    amountToPayLabel: "Amount to pay",
    calculateBtn: "Calculate",
    youPayLabel: "You pay",
    recipientGetsLabel: "Recipient gets steady dollars",
    verifyBtnPrefix: "Verify",
    splitTitle: "Split a group bill in seconds",
    splitSub:
      "Enter the total in local currency, add an optional tip, and send each friend their own 1-tap payment link or QR code.",
    eachFriendPays: "Each Friend Pays",
    requestTitle: "Ask for money in your own currency",
    requestSub: "Perfect for splitting dinner, freelancer invoices, or a local coffee shop counter.",
    safetyTitle: "Is this Solana coin safe to accept or buy?",
    safetySub:
      "We translate raw CoinGecko contract permissions, holder concentration, and market liquidity into five clear human questions.",
    checkSafetyBtn: "Check Safety",
    downloadReceipt: "Download Clean Receipt PNG",
  },
  es: {
    heroTitle: "Paga en tu moneda local. Sin jerga cripto.",
    heroSub:
      "Ve cada precio en Euros, Dólares o Pesos. Paga o divide cuentas con cualquier moneda líquida de Solana mientras el comercio recibe dólares digitales estables.",
    tabPay: "Pagar",
    tabSplit: "Dividir Cuenta",
    tabRequest: "Cobrar y QR",
    tabSafety: "Seguridad",
    step1: "Paso 1 · Monto del pago",
    step2: "Paso 2 · Elige cómo quieres pagar",
    step3: "Paso 3 · Resumen claro",
    localCurrencyLabel: "Tu moneda local",
    amountToPayLabel: "Monto a pagar",
    calculateBtn: "Calcular",
    youPayLabel: "Pagas",
    recipientGetsLabel: "El destinatario recibe dólares estables",
    verifyBtnPrefix: "Verificar",
    splitTitle: "Divide una cuenta en segundos",
    splitSub:
      "Escribe el total en tu moneda, elige propina y envía a cada amigo su enlace de pago o código QR.",
    eachFriendPays: "Cada amigo paga",
    requestTitle: "Solicita un pago en tu moneda",
    requestSub: "Ideal para dividir cenas, facturas freelance o mostradores locales.",
    safetyTitle: "¿Es seguro aceptar o comprar esta moneda?",
    safetySub:
      "Traducimos los datos de CoinGecko sobre permisos, concentración y liquidez en cinco preguntas simples.",
    checkSafetyBtn: "Revisar",
    downloadReceipt: "Descargar Recibo PNG",
  },
  tr: {
    heroTitle: "Kendi para biriminle öde. Sıfır kripto jargonu.",
    heroSub:
      "Her tutarı Euro, Dolar, Sterlin veya TL olarak gör. Cüzdanındaki herhangi bir Solana varlığıyla öde veya hesap bölüş; karşı taraf sabit dijital dolar alsın.",
    tabPay: "Ödeme Yap",
    tabSplit: "Hesap Bölüş",
    tabRequest: "Ödeme İste & QR",
    tabSafety: "Coin Güvenliği",
    step1: "Adım 1 · Ödeme Tutarı",
    step2: "Adım 2 · Hangi varlıkla ödeyeceksin?",
    step3: "Adım 3 · Sade Özet",
    localCurrencyLabel: "Yerel para birimin",
    amountToPayLabel: "Ödenecek tutar",
    calculateBtn: "Hesapla",
    youPayLabel: "Ödediğin",
    recipientGetsLabel: "Alıcı sabit dolar alır",
    verifyBtnPrefix: "Doğrula",
    splitTitle: "Arkadaşlarla hesabı saniyeler içinde bölüş",
    splitSub:
      "Toplam hesabı yerel para biriminle gir, istersen bahşiş ekle; her arkadaşa tek tıkla kişisel ödeme linki ve QR oluştur.",
    eachFriendPays: "Kişi Başı Pay",
    requestTitle: "Kendi para biriminle ödeme iste",
    requestSub: "Yemek hesabı, freelance fatura veya kafe kasası için saniyeler içinde hazır.",
    safetyTitle: "Bu Solana coini güvenli mi?",
    safetySub:
      "CoinGecko kontrat izinlerini, sahip dağılımını ve likiditeyi beş sade insan sorusuna çeviriyoruz.",
    checkSafetyBtn: "Güvenliği Kontrol Et",
    downloadReceipt: "Temiz Makbuz İndir (PNG)",
  },
  pt: {
    heroTitle: "Pague na sua moeda local. Zero jargão cripto.",
    heroSub:
      "Veja tudo em Euros, Dólares ou Reais. Pague ou divida contas com qualquer moeda líquida da Solana enquanto quem recebe ganha dólares digitais estáveis.",
    tabPay: "Pagar",
    tabSplit: "Dividir Conta",
    tabRequest: "Cobrar & QR",
    tabSafety: "Segurança",
    step1: "Passo 1 · Valor do pagamento",
    step2: "Passo 2 · Escolha como pagar",
    step3: "Passo 3 · Resumo simples",
    localCurrencyLabel: "Sua moeda local",
    amountToPayLabel: "Valor a pagar",
    calculateBtn: "Calcular",
    youPayLabel: "Você paga",
    recipientGetsLabel: "Destinatário recebe dólares estáveis",
    verifyBtnPrefix: "Verificar",
    splitTitle: "Divida uma conta em segundos",
    splitSub:
      "Digite o total na sua moeda local, inclua gorjeta opcional e envie a cada amigo seu link ou QR code de pagamento.",
    eachFriendPays: "Cada amigo paga",
    requestTitle: "Peça um pagamento na sua moeda",
    requestSub: "Perfeito para dividir jantares, faturas ou balcões locais.",
    safetyTitle: "Esta moeda Solana é segura?",
    safetySub:
      "Traduzimos permissões, concentração e liquidez da CoinGecko em cinco perguntas simples.",
    checkSafetyBtn: "Checar",
    downloadReceipt: "Baixar Recibo PNG",
  },
};
