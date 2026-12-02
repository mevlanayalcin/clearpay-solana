export interface LocalCurrency {
  code: string;
  symbol: string;
  name: string;
  flag: string;
  decimals: number;
}

export interface PayToken {
  symbol: string;
  name: string;
  coingeckoId: string;
  mint: string;
  decimals: number;
  isNativeSol?: boolean;
  tagline: string;
}

export const SUPPORTED_CURRENCIES: LocalCurrency[] = [
  { code: "eur", symbol: "€", name: "Euro", flag: "🇪🇺", decimals: 2 },
  { code: "usd", symbol: "$", name: "US Dollar", flag: "🇺🇸", decimals: 2 },
  { code: "gbp", symbol: "£", name: "British Pound", flag: "🇬🇧", decimals: 2 },
  { code: "try", symbol: "₺", name: "Turkish Lira", flag: "🇹🇷", decimals: 2 },
  { code: "cad", symbol: "CA$", name: "Canadian Dollar", flag: "🇨🇦", decimals: 2 },
  { code: "aud", symbol: "A$", name: "Australian Dollar", flag: "🇦🇺", decimals: 2 },
  { code: "chf", symbol: "CHF ", name: "Swiss Franc", flag: "🇨🇭", decimals: 2 },
  { code: "jpy", symbol: "¥", name: "Japanese Yen", flag: "🇯🇵", decimals: 0 },
  { code: "myr", symbol: "RM ", name: "Malaysian Ringgit", flag: "🇲🇾", decimals: 2 },
  { code: "php", symbol: "₱", name: "Philippine Peso", flag: "🇵🇭", decimals: 2 },
  { code: "inr", symbol: "₹", name: "Indian Rupee", flag: "🇮🇳", decimals: 2 },
  { code: "ngn", symbol: "₦", name: "Nigerian Naira", flag: "🇳🇬", decimals: 0 },
];

export const PAY_TOKENS: PayToken[] = [
  {
    symbol: "USDC",
    name: "USD Coin",
    coingeckoId: "usd-coin",
    mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    decimals: 6,
    tagline: "Digital dollar · steady value",
  },
  {
    symbol: "SOL",
    name: "Solana",
    coingeckoId: "solana",
    mint: "So11111111111111111111111111111111111111112",
    decimals: 9,
    isNativeSol: true,
    tagline: "Main Solana balance · instant swap",
  },
  {
    symbol: "JitoSOL",
    name: "Jito Staked SOL",
    coingeckoId: "jito-staked-sol",
    mint: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn",
    decimals: 9,
    tagline: "Savings SOL · earns staking rewards",
  },
  {
    symbol: "JUP",
    name: "Jupiter",
    coingeckoId: "jupiter-exchange-solana",
    mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    decimals: 6,
    tagline: "Popular Solana app coin",
  },
  {
    symbol: "BONK",
    name: "Bonk",
    coingeckoId: "bonk",
    mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    decimals: 5,
    tagline: "Community coin · high daily liquidity",
  },
  {
    symbol: "WIF",
    name: "dogwifhat",
    coingeckoId: "dogwifcoin",
    mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
    decimals: 6,
    tagline: "Community coin · widely traded",
  },
];

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const WSOL_MINT = "So11111111111111111111111111111111111111112";

export function getCurrency(code: string): LocalCurrency {
  const c = code.toLowerCase();
  return SUPPORTED_CURRENCIES.find((x) => x.code === c) ?? SUPPORTED_CURRENCIES[0];
}

export function getPayToken(symbolOrMint: string): PayToken {
  const q = symbolOrMint.trim();
  return (
    PAY_TOKENS.find((t) => t.symbol.toLowerCase() === q.toLowerCase() || t.mint === q) ??
    PAY_TOKENS[0]
  );
}

export function formatFiat(amount: number, currencyCode: string): string {
  const c = getCurrency(currencyCode);
  const formatted = amount.toLocaleString("en-US", {
    minimumFractionDigits: c.decimals,
    maximumFractionDigits: c.decimals,
  });
  return `${c.symbol}${formatted}`;
}
