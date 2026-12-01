import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { channelName } from "@/lib/channel-name";
import { rpc, supabase } from "@/lib/supabase";
import { useSession } from "@/providers/session";

export interface Wallet {
  balance_kobo: number;
  total_funded_kobo: number;
  total_spent_kobo: number;
  total_earned_kobo: number;
  total_withdrawn_kobo: number;
  payout_account: { bank_code: string; bank_name: string; account_number: string; account_name: string; verified: boolean } | null;
  settings: { min_topup_kobo: number; max_topup_kobo: number; min_withdrawal_kobo: number; auto_payouts: boolean; auto_payout_limit_kobo: number };
}

/** The user's WAKA wallet, kept live with realtime updates on the wallet row. */
export function useWallet() {
  const { session } = useSession();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["wallet-balance", session?.user.id], enabled: Boolean(session), queryFn: () => rpc<Wallet>("get_my_wallet"), refetchInterval: 30_000 });
  useEffect(() => {
    if (!session) return;
    const ch = supabase.channel(channelName(`wallet:${session.user.id}`))
      .on("postgres_changes", { event: "*", schema: "public", table: "wallets", filter: `user_id=eq.${session.user.id}` }, () => {
        qc.invalidateQueries({ queryKey: ["wallet-balance"] });
        qc.invalidateQueries({ queryKey: ["wallet-entries"] });
        qc.invalidateQueries({ queryKey: ["wallet"] });
      })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [session, qc]);
  return q;
}

export function invalidateMoney(qc: ReturnType<typeof useQueryClient>) {
  for (const k of ["wallet-balance", "wallet-entries", "wallet", "payments", "trip", "context", "withdrawals"]) qc.invalidateQueries({ queryKey: [k] });
}
