import { ClearPayApp } from "@/components/ClearPayApp";

export const dynamic = "force-dynamic";

export default async function PayLinkPage({
  searchParams,
}: {
  searchParams: Promise<{
    to?: string;
    currency?: string;
    amount?: string;
    label?: string;
    memo?: string;
  }>;
}) {
  const sp = await searchParams;
  return (
    <ClearPayApp
      initialParams={{
        to: sp.to,
        currency: sp.currency,
        amount: sp.amount ? Number(sp.amount) : undefined,
        label: sp.label,
        memo: sp.memo,
      }}
    />
  );
}
