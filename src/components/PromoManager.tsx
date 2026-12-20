import { useEffect, useState } from 'react';

type Promo = {
  id: number; code: string; type: 'PERCENT' | 'FIXED'; value: number;
  maxUses: number | null; usedCount: number; active: boolean; expiresAt: string | null;
};

// ПОДСТРОИТЬ: используйте тот же способ авторизации, что и в остальной админке
// (заголовок Authorization / cookie). Здесь для примера credentials: 'include'.
const adminFetch = (url: string, init: RequestInit = {}) =>
  fetch(url, { credentials: 'include', headers: { 'Content-Type': 'application/json' }, ...init });

export default function PromoManager() {
  const [list, setList] = useState<Promo[]>([]);
  const [form, setForm] = useState({ code: '', type: 'PERCENT', value: '', maxUses: '', expiresAt: '' });
  const [error, setError] = useState('');

  const load = async () => {
    const r = await adminFetch('/api/admin/promos');
    if (r.ok) setList(await r.json());
  };
  useEffect(() => { load(); }, []);

  const create = async () => {
    setError('');
    const r = await adminFetch('/api/admin/promos', {
      method: 'POST',
      body: JSON.stringify({
        ...form,
        maxUses: form.maxUses === '' ? null : Number(form.maxUses),
        expiresAt: form.expiresAt || null,
      }),
    });
    if (!r.ok) return setError((await r.json()).error ?? 'Ошибка');
    setForm({ code: '', type: 'PERCENT', value: '', maxUses: '', expiresAt: '' });
    load();
  };

  const toggle = async (p: Promo) => {
    await adminFetch(`/api/admin/promos/${p.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ ...p, active: !p.active }),
    });
    load();
  };

  const remove = async (p: Promo) => {
    if (!confirm(`Удалить промокод ${p.code}?`)) return;
    await adminFetch(`/api/admin/promos/${p.id}`, { method: 'DELETE' });
    load();
  };

  const input = 'rounded-lg border px-3 py-2 bg-transparent';

  return (
    <section className="space-y-4">
      <h2 className="text-xl font-bold">Промокоды</h2>

      <div className="grid gap-2 sm:grid-cols-5">
        <input className={`${input} uppercase`} placeholder="Код (SUSHI15)" value={form.code}
               onChange={e => setForm({ ...form, code: e.target.value })} />
        <select className={input} value={form.type} onChange={e => setForm({ ...form, type: e.target.value })}>
          <option value="PERCENT">Скидка, %</option>
          <option value="FIXED">Скидка, сом</option>
        </select>
        <input className={input} type="number" min={1} placeholder={form.type === 'PERCENT' ? '15' : '100'}
               value={form.value} onChange={e => setForm({ ...form, value: e.target.value })} />
        <input className={input} type="number" min={1} placeholder="Кол-во (пусто = без лимита)"
               value={form.maxUses} onChange={e => setForm({ ...form, maxUses: e.target.value })} />
        <input className={input} type="date" value={form.expiresAt}
               onChange={e => setForm({ ...form, expiresAt: e.target.value })} />
      </div>
      <button onClick={create} className="rounded-lg bg-red-600 px-4 py-2 text-white">Добавить</button>
      {error && <p className="text-red-600 text-sm">{error}</p>}

      <div className="space-y-2">
        {list.map(p => (
          <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3">
            <div>
              <b>{p.code}</b> — {p.type === 'PERCENT' ? `${p.value}%` : `${p.value} сом`}
              <div className="text-sm opacity-70">
                Использовано: {p.usedCount}{p.maxUses !== null ? ` / ${p.maxUses}` : ' (без лимита)'}
                {p.expiresAt && ` · до ${new Date(p.expiresAt).toLocaleDateString()}`}
                {!p.active && ' · отключён'}
              </div>
            </div>
            <div className="flex gap-3 text-sm">
              <button onClick={() => toggle(p)} className="underline">{p.active ? 'Отключить' : 'Включить'}</button>
              <button onClick={() => remove(p)} className="underline text-red-600">Удалить</button>
            </div>
          </div>
        ))}
        {list.length === 0 && <p className="opacity-60">Промокодов пока нет</p>}
      </div>
    </section>
  );
}
