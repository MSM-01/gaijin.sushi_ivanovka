import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useMemo } from 'react';
import type { L10n, Product } from '../data/menu';
import { useMenuStore } from './menu';

export const MAX_QTY = 99;

export interface OrderLine {
  id: string;
  qty: number;
  price: number;
  name?: L10n;
}

export interface AppliedPromo {
  code: string;
  type: 'PERCENT' | 'FIXED';
  value: number;
  /** Использование уже списано на сервере (при оформлении заказа). */
  redeemed?: boolean;
}

export function promoDiscount(promo: AppliedPromo | null, total: number): number {
  if (!promo) return 0;
  const raw = promo.type === 'PERCENT' ? Math.floor((total * promo.value) / 100) : promo.value;
  return Math.max(0, Math.min(total, raw));
}

export interface Order {
  id: string;
  createdAt: string;
  lines: OrderLine[];
  /** Сумма к оплате (уже со скидкой). */
  total: number;
  subtotal?: number;
  discount?: number;
  promoCode?: string;
}

interface CartState {
  /** productId -> quantity */
  lines: Record<string, number>;
  order: Order | null;
  promo: AppliedPromo | null;
  setPromo: (promo: AppliedPromo | null) => void;
  markPromoRedeemed: () => void;
  add: (id: string, qty?: number) => void;
  setQty: (id: string, qty: number) => void;
  remove: (id: string) => void;
  clear: () => void;
  createOrder: () => Order | null;
  clearOrder: () => void;
}

export interface CartItemData {
  product: Product;
  qty: number;
  sum: number;
}

export interface CartSummary {
  items: CartItemData[];
  count: number;
  /** Сумма без скидки. */
  total: number;
  discount: number;
  /** Сумма к оплате со скидкой. */
  payable: number;
}

export function summarize(lines: Record<string, number>, promo: AppliedPromo | null = null): CartSummary {
  const items: CartItemData[] = [];
  for (const [id, qty] of Object.entries(lines)) {
    const product = useMenuStore.getState().products.find((item) => item.id === id);
    if (!product || product.available === false || qty <= 0) continue;
    items.push({ product, qty, sum: product.price * qty });
  }
  const total = items.reduce((n, i) => n + i.sum, 0);
  const discount = promoDiscount(promo, total);
  return {
    items,
    count: items.reduce((n, i) => n + i.qty, 0),
    total,
    discount,
    payable: total - discount,
  };
}

function nextOrderId(): string {
  const now = new Date();
  const day = `${String(now.getFullYear()).slice(2)}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate(),
  ).padStart(2, '0')}`;
  let n = 1;
  try {
    const raw = localStorage.getItem('gaijin-order-seq');
    if (raw) {
      const saved = JSON.parse(raw) as { day: string; n: number };
      if (saved.day === day) n = saved.n + 1;
    }
    localStorage.setItem('gaijin-order-seq', JSON.stringify({ day, n }));
  } catch {
    n = Math.floor(Math.random() * 900) + 100;
  }
  return `G-${day}-${String(n).padStart(3, '0')}`;
}

export const useCart = create<CartState>()(
  persist(
    (set, get) => ({
      lines: {},
      order: null,
      promo: null,

      setPromo: (promo) => set({ promo }),
      markPromoRedeemed: () => set((s) => (s.promo ? { promo: { ...s.promo, redeemed: true } } : s)),

      add: (id, qty = 1) =>
        set((s) => ({
          lines: { ...s.lines, [id]: Math.min(MAX_QTY, (s.lines[id] ?? 0) + qty) },
        })),

      setQty: (id, qty) =>
        set((s) => {
          const next = { ...s.lines };
          if (qty <= 0) delete next[id];
          else next[id] = Math.min(MAX_QTY, qty);
          return { lines: next };
        }),

      remove: (id) =>
        set((s) => {
          const next = { ...s.lines };
          delete next[id];
          return { lines: next };
        }),

      clear: () => set({ lines: {}, promo: null }),

      createOrder: () => {
        const summary = summarize(get().lines, get().promo);
        if (summary.items.length === 0) return null;
        const existing = get().order;
        // Если корзина не менялась с момента последнего чека — оставляем тот же номер.
        if (existing) {
          const same =
            existing.lines.length === summary.items.length &&
            existing.lines.every((l) => get().lines[l.id] === l.qty) &&
            existing.total === summary.payable;
          if (same) return existing;
        }
        const order: Order = {
          id: nextOrderId(),
          createdAt: new Date().toISOString(),
          lines: summary.items.map((i) => ({
            id: i.product.id,
            qty: i.qty,
            price: i.product.price,
            name: i.product.name,
          })),
          total: summary.payable,
          ...(summary.discount > 0
            ? { subtotal: summary.total, discount: summary.discount, promoCode: get().promo?.code }
            : {}),
        };
        set({ order });
        return order;
      },

      clearOrder: () => set({ order: null, promo: null }),
    }),
    {
      name: 'gaijin-cart',
      version: 1,
      partialize: (s) => ({ lines: s.lines, order: s.order, promo: s.promo }),
    },
  ),
);

export function useCartSummary(): CartSummary {
  const lines = useCart((s) => s.lines);
  const promo = useCart((s) => s.promo);
  const products = useMenuStore((s) => s.products);
  return useMemo(() => summarize(lines, promo), [lines, promo, products]);
}
