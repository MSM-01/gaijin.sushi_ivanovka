import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Maximize, MessageCircle, ShoppingBag, Tag, Trash2 } from 'lucide-react';
import CartItem from '../components/CartItem';
import { useCart, useCartSummary } from '../store/cart';
import { usePromo, calcDiscount, type PromoError } from '../store/promo';
import { useI18n } from '../i18n/useI18n';
import { INFO } from '../data/info';

export default function CartPage() {
  const { t, money, tr } = useI18n();
  const navigate = useNavigate();
  const { items, count, total: subtotal } = useCartSummary();
  const clear = useCart((s) => s.clear);
  const createOrder = useCart((s) => s.createOrder);
  const { applied, apply, redeem, clear: clearPromo } = usePromo();
  const [orderComment, setOrderComment] = useState('');
  const [promoInput, setPromoInput] = useState('');
  const [promoError, setPromoError] = useState<PromoError | null>(null);
  const [busy, setBusy] = useState(false);
  const whatsappNumber = INFO.whatsapp.replace(/\D/g, '');

  const discount = calcDiscount(applied, subtotal);
  const total = subtotal - discount;

  useEffect(() => {
    if (!whatsappNumber) console.warn('WhatsApp is not configured in src/data/info.ts.');
  }, [whatsappNumber]);

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center gap-4 px-6 py-24 text-center">
        <div className="flex h-24 w-24 items-center justify-center rounded-full bg-surface text-brand">
          <ShoppingBag size={44} />
        </div>
        <h1 className="font-display text-2xl">{t('cart.empty.title')}</h1>
        <p className="max-w-xs text-mute">{t('cart.empty.text')}</p>
        <Link to="/" className="btn-primary mt-2">
          {t('cart.toMenu')}
        </Link>
      </div>
    );
  }

  const handleClear = () => {
    if (window.confirm(t('cart.confirmClear'))) {
      clear();
      clearPromo();
    }
  };

  const handleApplyPromo = async () => {
    const code = promoInput.trim();
    if (!code || busy) return;
    setBusy(true);
    setPromoError(await apply(code, subtotal));
    setBusy(false);
    setPromoInput('');
  };

  // Списывает использование промокода и создаёт заказ.
  // Если промокод уже недействителен — заказ не создаётся, гость видит ошибку.
  const finalizeOrder = async () => {
    if (busy) return null;
    setBusy(true);
    const err = await redeem(subtotal);
    if (err) {
      setPromoError(err);
      setBusy(false);
      return null;
    }
    const order = createOrder({ promoCode: applied?.code, discount });
    if (order) clearPromo();
    setBusy(false);
    return order;
  };

  const handleCheckout = async () => {
    const order = await finalizeOrder();
    if (order) navigate('/receipt');
  };

  const handleWhatsAppSend = async () => {
    // Открываем вкладку сразу по клику, иначе браузер заблокирует её после await
    const win = window.open('about:blank', '_blank');
    if (win) win.opener = null;

    const order = await finalizeOrder();
    if (!order) {
      win?.close();
      return;
    }
    const comment = orderComment.trim();
    const message = [
      'Заказ GAIJIN SUSHI',
      `Номер заказа: ${order.id}`,
      ...order.lines.map((line) => {
        const name = line.name?.ru ?? items.find((item) => item.product.id === line.id)?.product.name.ru ?? line.id;
        const lineTotal = (line.price * line.qty).toLocaleString('ru-RU');
        return `• ${name} × ${line.qty} — ${lineTotal} с`;
      }),
      ...(discount > 0
        ? [`Промокод: ${applied?.code}`, `Скидка: −${discount.toLocaleString('ru-RU')} с`]
        : []),
      `Итого: ${total.toLocaleString('ru-RU')} с`,
      ...(comment ? [`Комментарий: ${comment}`] : []),
    ].join('\n');

    const url = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}`;
    if (win) win.location.href = url;
    else window.location.href = url;
  };

  return (
    <div className="px-4 py-5 sm:px-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl">{t('cart.title')}</h1>
        <button
          type="button"
          onClick={handleClear}
          className="inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm font-bold text-mute transition hover:bg-surface hover:text-brand"
        >
          <Trash2 size={17} />
          {t('cart.clear')}
        </button>
      </div>

      <div className="md:grid md:grid-cols-[1fr_24rem] md:items-start md:gap-6">
        {/* ЛЕВАЯ КОЛОНКА: Список товаров с кнопками изменения количества */}
        <div className="space-y-3">
          {items.map((item) => (
            <CartItem key={item.product.id} item={item} />
          ))}
        </div>

        {/* ПРАВАЯ КОЛОНКА: Блок "Проверьте заказ" и кнопки отправки */}
        <section className="sticky top-24 z-20 mt-5 space-y-4 md:mt-0">
          <div className="rounded-3xl border border-line bg-bg p-6 shadow-sm">
            <h2 className="font-display text-xl font-bold">{t('cart.whatsappTitle')}</h2>

            <div className="mt-4 max-h-60 overflow-y-auto divide-y divide-line pr-1">
              {items.map((item) => (
                <div key={item.product.id} className="flex items-start justify-between gap-3 py-2.5 first:pt-0">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-sm leading-snug">{tr(item.product.name)}</p>
                    <p className="mt-0.5 text-xs text-mute">
                      {item.qty} × {money(item.product.price)}
                    </p>
                  </div>
                  <p className="shrink-0 text-sm font-extrabold tabular-nums">{money(item.sum)}</p>
                </div>
              ))}
            </div>

            {/* ПРОМОКОД */}
            <div className="mt-4 border-t border-line pt-4">
              {applied ? (
                <div className="flex items-center justify-between gap-3 rounded-2xl bg-surface px-3 py-2.5 text-sm">
                  <span className="inline-flex min-w-0 items-center gap-2 font-bold">
                    <Tag size={16} className="shrink-0 text-brand" />
                    <span className="truncate">
                      {applied.code} ({applied.type === 'PERCENT' ? `${applied.value}%` : money(applied.value)})
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      clearPromo();
                      setPromoError(null);
                    }}
                    className="shrink-0 text-xs font-bold text-mute underline hover:text-brand"
                  >
                    {t('cart.promo.remove')}
                  </button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <input
                    value={promoInput}
                    onChange={(e) => {
                      setPromoInput(e.target.value.toUpperCase().slice(0, 32));
                      setPromoError(null);
                    }}
                    onKeyDown={(e) => e.key === 'Enter' && handleApplyPromo()}
                    placeholder={t('cart.promo.placeholder')}
                    autoCapitalize="characters"
                    autoComplete="off"
                    className="admin-input min-w-0 flex-1 rounded-full border border-line bg-surface px-4 text-sm uppercase outline-none focus:border-brand"
                  />
                  <button
                    type="button"
                    onClick={handleApplyPromo}
                    disabled={busy || !promoInput.trim()}
                    className="min-h-11 shrink-0 rounded-full bg-brand px-4 text-sm font-bold text-white transition disabled:opacity-50"
                  >
                    {t('cart.promo.apply')}
                  </button>
                </div>
              )}
              {promoError && (
                <p className="mt-2 text-xs font-bold text-brand">{t(`cart.promo.err.${promoError}`)}</p>
              )}
            </div>

            <div className="mt-4 flex items-center justify-between text-mute text-sm">
              <span>{t('cart.positions')}</span>
              <span className="font-bold tabular-nums">
                {count} {t('cart.pcs')}
              </span>
            </div>

            {discount > 0 && (
              <>
                <div className="mt-2 flex items-center justify-between text-sm text-mute">
                  <span>{t('cart.promo.subtotal')}</span>
                  <span className="font-bold tabular-nums">{money(subtotal)}</span>
                </div>
                <div className="mt-2 flex items-center justify-between text-sm">
                  <span className="text-mute">{t('cart.promo.discount')}</span>
                  <span className="font-bold tabular-nums text-brand">−{money(discount)}</span>
                </div>
              </>
            )}

            <div className="mt-2 flex items-end justify-between">
              <span className="text-base font-bold">{t('cart.total')}</span>
              <span className="text-2xl font-extrabold text-brand tabular-nums">{money(total)}</span>
            </div>

            <div className="mt-4">
              <label className="block text-xs font-bold text-mute">
                {t('cart.orderComment')}
                <textarea
                  value={orderComment}
                  onChange={(event) => setOrderComment(event.target.value.slice(0, 500))}
                  placeholder={t('cart.commentPlaceholder')}
                  maxLength={500}
                  rows={2}
                  className="admin-input mt-1.5 w-full resize-y rounded-2xl border border-line bg-surface p-2.5 text-xs outline-none focus:border-brand"
                />
              </label>
            </div>
          </div>

          {/* Кнопки действий */}
          <div className="rounded-3xl border border-line bg-bg p-5 shadow-2xl">
            {whatsappNumber && (
              <button
                type="button"
                onClick={handleWhatsAppSend}
                disabled={busy}
                className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-[#25D366] px-5 text-lg font-extrabold text-white shadow-lg transition hover:bg-[#1fb85a] disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#25D366]"
              >
                <MessageCircle size={22} />
                {t('cart.sendWhatsApp')}
              </button>
            )}
            <button
              type="button"
              onClick={handleCheckout}
              disabled={busy}
              className="btn-primary mt-3 min-h-14 w-full text-lg disabled:opacity-60"
            >
              <Maximize size={22} />
              {t('cart.checkout')}
            </button>
            <p className="mt-3 text-center text-xs leading-relaxed text-mute">{t('cart.checkoutHint')}</p>
            <Link to="/" className="btn-secondary mt-3 w-full">
              <ArrowLeft size={18} />
              {t('cart.continue')}
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
