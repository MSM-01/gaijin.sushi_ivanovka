import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type AppliedPromo = { code: string; type: 'PERCENT' | 'FIXED'; value: number };
export type PromoError = 'not_found' | 'expired' | 'exhausted' | 'network' | 'unknown';

export const calcDiscount = (p: AppliedPromo | null, subtotal: number) => {
  if (!p) return 0;
  const raw = p.type === 'PERCENT' ? Math.floor((subtotal * p.value) / 100) : p.value;
  return Math.max(0, Math.min(raw, subtotal));
};

const toError = (code: unknown): PromoError =>
  code === 'not_found' || code === 'expired' || code === 'exhausted' ? code : 'unknown';

const post = (url: string, body: unknown) =>
  fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

type State = {
  applied: AppliedPromo | null;
  apply: (code: string, subtotal: number) => Promise<PromoError | null>;
  redeem: (subtotal: number) => Promise<PromoError | null>;
  clear: () => void;
};

export const usePromo = create<State>()(
  persist(
    (set, get) => ({
      applied: null,
      async apply(code, subtotal) {
        try {
          const r = await post('/api/promo/validate', { code, subtotal });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) return toError(j.error);
          set({ applied: { code: j.code, type: j.type, value: j.value } });
          return null;
        } catch {
          return 'network';
        }
      },
      async redeem(subtotal) {
        const p = get().applied;
        if (!p) return null;
        try {
          const r = await post('/api/promo/redeem', { code: p.code, subtotal });
          if (!r.ok) {
            const j = await r.json().catch(() => ({}));
            set({ applied: null });
            return toError(j.error);
          }
          return null;
        } catch {
          return 'network';
        }
      },
      clear: () => set({ applied: null }),
    }),
    { name: 'gaijin-promo' }
  )
);
