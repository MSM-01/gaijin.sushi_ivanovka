import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Maximize, MessageCircle, ShoppingBag, Tag, Trash2 } from 'lucide-react';
import CartItem from '../components/CartItem';
import { useCart, useCartSummary, type AppliedPromo } from '../store/cart';
import { apiRequest } from '../lib/api';
import { useI18n } from '../i18n/useI18n';
import { INFO } from '../data/info';

export default function CartPage() {
  const { t, money, tr } = useI18n();
  const navigate = useNavigate();
  const { items, count, total, discount, payable } = useCartSummary();
  const promo = useCart((s) => s.promo);
  const setPromo = useCart((s) => s.setPromo);
  const markPromoRedeemed = useCart((s) => s.markPromoRedeemed);
  const [promoInput, setPromoInput] = useState('');
  const [promoError, setPromoError] = useState('');
  const [promoBusy, setPromoBusy] = useState(false);
  const clear = useCart((s) => s.clear);
  const createOrder = useCart((s) => s.createOrder);
  const [orderComment, setOrderComment] = useState('');
  const whatsappNumber = INFO.whatsapp.replace(/\D/g, '');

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
    if (window.confirm(t('cart.confirmClear'))) clear();
  };

  const applyPromo = async () => {
    const code = promoInput.trim();
    if (!code) return;
    setPromoBusy(true);
    setPromoError('');
    try {
      const result = await apiRequest<AppliedPromo>('/promo/validate', {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
      setPromo({ code: result.code, type: result.type, value: result.value });
      setPromoInput('');
    } catch (error) {
      setPromoError(error instanceof Error ? error.message : 'Не удалось проверить промокод.');
    } finally {
      setPromoBusy(false);
    }
  };

  /** Списывает использование промокода один раз за заказ. Возвращает false, если промокод уже недействителен. */
  const redeemPromo = async (): Promise<boolean> => {
    if (!promo || promo.redeemed) return true;
    try {
      await apiRequest<void>('/promo/redeem', { method: 'POST', body: JSON.stringify({ code: promo.code }) });
      markPromoRedeemed();
      return true;
    } catch (error) {
      setPromo(null);
      setPromoError(error instanceof Error ? error.message : 'Промокод больше не действует.');
      return false;
    }
  };

  const handleCheckout = async () => {
    if (promoBusy) return;
    setPromoBusy(true);
    const ok = await redeemPromo();
    setPromoBusy(false);
    if (!ok) return;
    const order = createOrder();
    if (order) navigate('/receipt');
  };

  const handleWhatsAppSend = async () => {
    if (promoBusy) return;
    setPromoBusy(true);
    const ok = await redeemPromo();
    setPromoBusy(false);
    if (!ok) return;
    const order = createOrder();
    if (!order) return;
    const comment = orderComment.trim();
    const message = [
      'Заказ GAIJIN SUSHI',
      `Номер заказа: ${order.id}`,
      ...order.lines.map((line) => {
        const name = line.name?.ru ?? items.find((item) => item.product.id === line.id)?.product.name.ru ?? line.id;
        const lineTotal = (line.price * line.qty).toLocaleString('ru-RU');
        return `• ${name} × ${line.qty} — ${lineTotal} с`;
      }),
      ...(order.discount
        ? [`Промокод ${order.promoCode}: −${order.discount.toLocaleString('ru-RU')} с`]
        : []),
      `Итого: ${order.total.toLocaleString('ru-RU')} с`,
      ...(comment ? [`Комментарий: ${comment}`] : []),
    ].join('\n');

    window.open(`https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}`, '_blank', 'noopener');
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

            <div className="mt-4 flex items-center justify-between border-t border-line pt-4 text-mute text-sm">
              <span>{t('cart.positions')}</span>
              <span className="font-bold tabular-nums">{count} {t('cart.pcs')}</span>
            </div>
            
            <div className="mt-4 border-t border-line pt-4">
              {promo ? (
                <div className="flex items-center justify-between gap-3 rounded-2xl bg-green-500/10 px-3 py-2.5 text-sm">
                  <span className="flex min-w-0 items-center gap-2 font-bold text-green-700">
                    <Tag size={16} className="shrink-0" />
                    <span className="truncate">
                      {promo.code} · {promo.type === 'PERCENT' ? `−${promo.value}%` : `−${money(promo.value)}`}
                    </span>
                  </span>
                  {!promo.redeemed && (
                    <button type="button" onClick={() => setPromo(null)} className="shrink-0 text-xs font-bold text-mute underline">
                      {t('cart.promoRemove')}
                    </button>
                  )}
                </div>
              ) : (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void applyPromo();
                  }}
                  className="flex gap-2"
                >
                  <input
                    aria-label={t('cart.promo')}
                    placeholder={t('cart.promoPlaceholder')}
                    value={promoInput}
                    maxLength={32}
                    autoCapitalize="characters"
                    onChange={(event) => setPromoInput(event.target.value.toUpperCase())}
                    className="admin-input min-w-0 flex-1 !text-sm uppercase"
                  />
                  <button type="submit" disabled={promoBusy || !promoInput.trim()} className="btn-secondary min-h-11 shrink-0 !px-4 text-sm">
                    {t('cart.promoApply')}
                  </button>
                </form>
              )}
              {promoError && <p role="alert" className="mt-2 text-xs font-semibold text-brand">{promoError}</p>}
            </div>

            {discount > 0 && (
              <>
                <div className="mt-3 flex items-center justify-between text-sm text-mute">
                  <span>{t('cart.subtotal')}</span>
                  <span className="tabular-nums">{money(total)}</span>
                </div>
                <div className="mt-1 flex items-center justify-between text-sm font-bold text-green-700">
                  <span>{t('cart.discount')}</span>
                  <span className="tabular-nums">−{money(discount)}</span>
                </div>
              </>
            )}

            <div className="mt-2 flex items-end justify-between">
              <span className="text-base font-bold">{t('cart.total')}</span>
              <span className="text-2xl font-extrabold text-brand tabular-nums">{money(payable)}</span>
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
                onClick={() => void handleWhatsAppSend()}
                className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-[#25D366] px-5 text-lg font-extrabold text-white shadow-lg transition hover:bg-[#1fb85a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#25D366]"
              >
                <MessageCircle size={22} />
                {t('cart.sendWhatsApp')}
              </button>
            )}
            <button type="button" onClick={() => void handleCheckout()} disabled={promoBusy} className="btn-primary mt-3 min-h-14 w-full text-lg">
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
