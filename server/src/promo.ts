import { randomBytes } from 'node:crypto';
import type { PromoCode } from '@prisma/client';
import { prisma } from './db.js';

export function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

/** Читаемый случайный код без похожих символов (0/O, 1/I). */
export function generateCode(length = 8): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(length);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

export type PromoProblem = 'inactive' | 'expired' | 'exhausted';

export function promoProblem(promo: PromoCode, now = new Date()): PromoProblem | null {
  if (!promo.active) return 'inactive';
  if (promo.expiresAt && promo.expiresAt <= now) return 'expired';
  if (promo.maxUses !== null && promo.usedCount >= promo.maxUses) return 'exhausted';
  return null;
}

export const promoProblemText: Record<PromoProblem, string> = {
  inactive: 'Промокод недействителен.',
  expired: 'Срок действия промокода истёк.',
  exhausted: 'Промокод уже использован максимальное число раз.',
};

export function discountFor(promo: Pick<PromoCode, 'type' | 'value'>, total: number): number {
  const raw = promo.type === 'PERCENT' ? Math.floor((total * promo.value) / 100) : promo.value;
  return Math.max(0, Math.min(total, raw));
}

/**
 * Атомарно списывает одно использование. Возвращает false, если промокод
 * неактивен, истёк или лимит исчерпан (в том числе при гонке двух заказов).
 */
export async function redeemPromo(code: string): Promise<boolean> {
  const affected = await prisma.$executeRaw`
    UPDATE "PromoCode"
    SET "usedCount" = "usedCount" + 1, "updatedAt" = NOW()
    WHERE "code" = ${code}
      AND "active" = true
      AND ("expiresAt" IS NULL OR "expiresAt" > NOW())
      AND ("maxUses" IS NULL OR "usedCount" < "maxUses")`;
  return affected > 0;
}
