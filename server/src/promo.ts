import { Router } from 'express';
import { prisma } from './db';            // ПОДСТРОИТЬ: откуда у вас экспортируется PrismaClient
import { requireAdmin } from './auth';    // ПОДСТРОИТЬ: ваш middleware проверки админа

export const promoPublic = Router();
export const promoAdmin = Router();

const normalize = (c: unknown) => String(c ?? '').trim().toUpperCase();

export function calcDiscount(type: 'PERCENT' | 'FIXED', value: number, subtotal: number) {
  const raw = type === 'PERCENT' ? Math.floor((subtotal * value) / 100) : value;
  return Math.max(0, Math.min(raw, subtotal));
}

async function findUsable(code: string) {
  const promo = await prisma.promoCode.findUnique({ where: { code } });
  if (!promo || !promo.active) return { error: 'not_found' as const };
  if (promo.expiresAt && promo.expiresAt < new Date()) return { error: 'expired' as const };
  if (promo.maxUses !== null && promo.usedCount >= promo.maxUses) return { error: 'exhausted' as const };
  return { promo };
}

// ---------- Публичные ----------

// Проверка кода (ничего не списывает)
promoPublic.post('/validate', async (req, res) => {
  const code = normalize(req.body.code);
  const subtotal = Number(req.body.subtotal) || 0;
  const r = await findUsable(code);
  if ('error' in r) return res.status(400).json({ error: r.error });
  const { promo } = r;
  res.json({
    code: promo.code,
    type: promo.type,
    value: promo.value,
    discount: calcDiscount(promo.type, promo.value, subtotal),
  });
});

// Списание одного использования (при показе чека кассиру)
promoPublic.post('/redeem', async (req, res) => {
  const code = normalize(req.body.code);
  const subtotal = Number(req.body.subtotal) || 0;
  const r = await findUsable(code);
  if ('error' in r) return res.status(400).json({ error: r.error });
  const { promo } = r;

  // атомарно: не даст уйти за лимит при одновременных запросах
  const upd = await prisma.promoCode.updateMany({
    where: {
      id: promo.id,
      active: true,
      ...(promo.maxUses !== null ? { usedCount: { lt: promo.maxUses } } : {}),
    },
    data: { usedCount: { increment: 1 } },
  });
  if (upd.count === 0) return res.status(400).json({ error: 'exhausted' });

  res.json({
    code: promo.code,
    type: promo.type,
    value: promo.value,
    discount: calcDiscount(promo.type, promo.value, subtotal),
  });
});

// ---------- Админка ----------

promoAdmin.use(requireAdmin);

promoAdmin.get('/', async (_req, res) => {
  res.json(await prisma.promoCode.findMany({ orderBy: { createdAt: 'desc' } }));
});

function parseBody(b: any) {
  const code = normalize(b.code);
  const type = b.type === 'FIXED' ? 'FIXED' : 'PERCENT';
  const value = Math.floor(Number(b.value));
  const maxUses = b.maxUses === null || b.maxUses === '' || b.maxUses === undefined
    ? null : Math.floor(Number(b.maxUses));
  const expiresAt = b.expiresAt ? new Date(b.expiresAt) : null;

  if (!/^[A-Z0-9_-]{3,32}$/.test(code)) return { error: 'Код: 3–32 символа, латиница, цифры, - или _' };
  if (!Number.isFinite(value) || value < 1) return { error: 'Значение должно быть больше 0' };
  if (type === 'PERCENT' && value > 100) return { error: 'Процент не может быть больше 100' };
  if (maxUses !== null && (!Number.isFinite(maxUses) || maxUses < 1)) return { error: 'Количество должно быть ≥ 1' };
  if (expiresAt && isNaN(expiresAt.getTime())) return { error: 'Неверная дата' };
  return { data: { code, type, value, maxUses, expiresAt, active: b.active !== false } };
}

promoAdmin.post('/', async (req, res) => {
  const p = parseBody(req.body);
  if ('error' in p) return res.status(400).json({ error: p.error });
  try {
    res.status(201).json(await prisma.promoCode.create({ data: p.data }));
  } catch {
    res.status(409).json({ error: 'Такой код уже существует' });
  }
});

promoAdmin.patch('/:id', async (req, res) => {
  const p = parseBody(req.body);
  if ('error' in p) return res.status(400).json({ error: p.error });
  try {
    res.json(await prisma.promoCode.update({ where: { id: Number(req.params.id) }, data: p.data }));
  } catch {
    res.status(404).json({ error: 'Не найден или код уже занят' });
  }
});

promoAdmin.delete('/:id', async (req, res) => {
  await prisma.promoCode.delete({ where: { id: Number(req.params.id) } }).catch(() => null);
  res.status(204).end();
});
