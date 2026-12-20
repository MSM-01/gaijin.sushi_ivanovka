import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type AppliedPromo = { code: string; type: 'PERCENT' | 'FIXED'; value: number };

export const calcDiscount = (p: AppliedPromo | null, subtotal: number) => {
  if (!p) return 0;
  const raw = p.type === 'PERCENT' ? Math.floor((subtotal * p.value) / 100) : p.value;
  return Math.max(0, Math.min(raw, subtotal));
};

const ERRORS: Record<string, string> = {
  not_found: 'Промокод не найден',
  expired: 'Срок действия промокода истёк',
  exhausted: 'Промокод уже использован максимальное число раз',
};

type State = {
  applied: AppliedPromo | null;
  apply: (code: string, subtotal: number) => Promise<string | null>; // null = успех, иначе текст ошибки
  redeem: (subtotal: number) => Promise<string | null>;
  clear: () => void;
};

export const usePromo = create<State>()(
  persist(
    (set, get) => ({
      applied: null,
      async apply(code, subtotal) {
        try {
          const r = await fetch('/api/promo/validate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code, subtotal }),
          });
          const j = await r.json();
          if (!r.ok) return ERRORS[j.error] ?? 'Не удалось применить промокод';
          set({ applied: { code: j.code, type: j.type, value: j.value } });
          return null;
        } catch {
          return 'Нет связи с сервером';
        }
      },
      async redeem(subtotal) {
        const p = get().applied;
        if (!p) return null;
        try {
          const r = await fetch('/api/promo/redeem', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code: p.code, subtotal }),
          });
          if (!r.ok) {
            const j = await r.json().catch(() => ({}));
            set({ applied: null });
            return ERRORS[j.error] ?? 'Промокод больше не действует';
          }
          return null;
        } catch {
          return 'Нет связи с сервером';
        }
      },
      clear: () => set({ applied: null }),
    }),
    { name: 'gaijin-promo' }
  )
);
