import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ImagePlus, Languages, LogOut, Plus, Save, Tag, Trash2, X } from 'lucide-react';
import ProductImage from '../components/ProductImage';
import { apiRequest, uploadBinary } from '../lib/api';
import { compressImage } from '../lib/image';
import { useI18n } from '../i18n/useI18n';
import { useMenuStore } from '../store/menu';

interface AdminCategory {
  id: string;
  nameRu: string;
  nameEn: string;
  nameKy: string;
  active: boolean;
  sortOrder: number;
}

interface AdminProduct {
  id: string;
  categoryId: string;
  category: { nameRu: string };
  nameRu: string;
  nameEn: string;
  nameKy: string;
  descriptionRu: string;
  descriptionEn: string;
  descriptionKy: string;
  priceKgs: number;
  imageUrl: string | null;
  available: boolean;
  active: boolean;
  sortOrder: number;
}

interface Translation {
  nameEn: string;
  nameKy: string;
  descriptionEn: string;
  descriptionKy: string;
}

/** Переводит русский текст на английский и кыргызский через API сервера (Gemini). */
function requestTranslation(nameRu: string, descriptionRu = ''): Promise<Translation> {
  return apiRequest<Translation>('/admin/translate', {
    method: 'POST',
    body: JSON.stringify({ nameRu, descriptionRu }),
  });
}

interface TextFields {
  nameRu: string;
  nameEn: string;
  nameKy: string;
  descriptionRu?: string;
  descriptionEn?: string;
  descriptionKy?: string;
}

type TranslationField = keyof Translation;

/**
 * Какие переводы нужно заполнить при сохранении:
 * - пустые поля (новое блюдо или перевод ещё не делали);
 * - поля, у которых изменился русский текст, если админ не поправил перевод вручную в этой же правке.
 * Перевод, который админ изменил в форме сам, не перезаписывается.
 */
function fieldsToTranslate(form: TextFields, original?: TextFields | null): TranslationField[] {
  const fields: TranslationField[] = [];
  const same = (a?: string, b?: string) => (a ?? '').trim() === (b ?? '').trim();
  const nameChanged = original ? !same(form.nameRu, original.nameRu) : false;
  const descriptionChanged = original ? !same(form.descriptionRu, original.descriptionRu) : false;
  const hasDescription = Boolean(form.descriptionRu?.trim());

  for (const field of ['nameEn', 'nameKy'] as const) {
    const untouched = original ? same(form[field], original[field]) : true;
    if (!form[field].trim() || (nameChanged && untouched)) fields.push(field);
  }
  if (form.descriptionRu !== undefined) {
    for (const field of ['descriptionEn', 'descriptionKy'] as const) {
      const untouched = original ? same(form[field], original[field]) : true;
      const empty = !form[field]?.trim();
      if ((hasDescription && empty) || (descriptionChanged && untouched)) fields.push(field);
    }
  }
  return fields;
}

/** Дополняет форму автопереводом для нужных полей. Возвращает форму без изменений, если переводить нечего. */
async function withTranslations<T extends TextFields>(form: T, original?: TextFields | null): Promise<T> {
  const fields = fieldsToTranslate(form, original);
  if (fields.length === 0) return form;
  const translation = await requestTranslation(form.nameRu, form.descriptionRu ?? '');
  const updates: Partial<Translation> = {};
  for (const field of fields) updates[field] = translation[field];
  return { ...form, ...updates };
}

interface AdminPromo {
  id: string;
  code: string;
  type: 'PERCENT' | 'FIXED';
  value: number;
  maxUses: number | null;
  usedCount: number;
  expiresAt: string | null;
  active: boolean;
}

interface PromoForm {
  code: string;
  type: 'PERCENT' | 'FIXED';
  value: string;
  maxUses: string;
  limitTime: boolean;
  mode: 'duration' | 'date';
  untilDate: string;
  untilHour: string;
  untilMinute: string;
  duration: string;
  unit: 'minutes' | 'hours' | 'days';
}

const blankPromo: PromoForm = { code: '', type: 'PERCENT', value: '', maxUses: '', limitTime: false, mode: 'duration', untilDate: '', untilHour: '23', untilMinute: '59', duration: '', unit: 'hours' };
const UNIT_MINUTES = { minutes: 1, hours: 60, days: 1440 } as const;

function promoStatus(promo: AdminPromo): string {
  if (!promo.active) return 'Отключён';
  if (promo.expiresAt && new Date(promo.expiresAt) <= new Date()) return 'Срок истёк';
  if (promo.maxUses !== null && promo.usedCount >= promo.maxUses) return 'Лимит исчерпан';
  return 'Действует';
}

interface Catalog {
  categories: AdminCategory[];
  products: AdminProduct[];
}

interface CategoryForm {
  nameRu: string;
  nameEn: string;
  nameKy: string;
  active: boolean;
  sortOrder: number;
}

interface ProductForm {
  categoryId: string;
  nameRu: string;
  nameEn: string;
  nameKy: string;
  descriptionRu: string;
  descriptionEn: string;
  descriptionKy: string;
  priceKgs: number;
  imageUrl: string;
  available: boolean;
  active: boolean;
  sortOrder: number;
}

const blankCategory: CategoryForm = { nameRu: '', nameEn: '', nameKy: '', active: true, sortOrder: 0 };
const blankProduct = (categoryId = ''): ProductForm => ({
  categoryId,
  nameRu: '',
  nameEn: '',
  nameKy: '',
  descriptionRu: '',
  descriptionEn: '',
  descriptionKy: '',
  priceKgs: 0,
  imageUrl: '',
  available: true,
  active: true,
  sortOrder: 0,
});

export default function AdminPage() {
  const { t } = useI18n();
  const [checkingSession, setCheckingSession] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [catalog, setCatalog] = useState<Catalog>({ categories: [], products: [] });
  const [categoryForm, setCategoryForm] = useState<CategoryForm>(blankCategory);
  const [productForm, setProductForm] = useState<ProductForm>(blankProduct());
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [promos, setPromos] = useState<AdminPromo[]>([]);
  const [promoForm, setPromoForm] = useState<PromoForm>(blankPromo);
  const [busy, setBusy] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [imageUploading, setImageUploading] = useState(false);
  const [imageUploadError, setImageUploadError] = useState('');
  const [imagePreview, setImagePreview] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const imageInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!imagePreview.startsWith('blob:')) return;
    return () => URL.revokeObjectURL(imagePreview);
  }, [imagePreview]);

  const loadCatalog = useCallback(async () => {
    const data = await apiRequest<Catalog>('/admin/catalog');
    setCatalog(data);
    setProductForm((current) => ({
      ...current,
      categoryId: current.categoryId || data.categories[0]?.id || '',
    }));
  }, []);

  useEffect(() => {
    apiRequest<{ username: string }>('/admin/session')
      .then((session) => {
        setUsername(session.username);
        setAuthenticated(true);
      })
      .catch((sessionError: unknown) => {
        setAuthenticated(false);
        if (
          sessionError instanceof Error &&
          !sessionError.message.startsWith('Требуется вход') &&
          !sessionError.message.startsWith('Сессия истекла')
        ) {
          setError(sessionError.message);
        }
      })
      .finally(() => setCheckingSession(false));
  }, []);

  const loadPromos = useCallback(async () => {
    setPromos(await apiRequest<AdminPromo[]>('/admin/promos'));
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    loadPromos().catch((loadError: unknown) => {
      setError(loadError instanceof Error ? loadError.message : 'Не удалось загрузить промокоды.');
    });
    loadCatalog().catch((loadError: unknown) => {
      setError(loadError instanceof Error ? loadError.message : 'Не удалось загрузить каталог.');
    });
  }, [authenticated, loadCatalog, loadPromos]);

  const runAction = async (action: () => Promise<void>, successMessage: string) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
      setNotice(successMessage);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Не удалось выполнить действие.');
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await runAction(async () => {
      const session = await apiRequest<{ username: string }>('/admin/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      setUsername(session.username);
      setPassword('');
      setAuthenticated(true);
    }, 'Вход выполнен.');
  };

  const handleLogout = async () => {
    await runAction(async () => {
      await apiRequest<void>('/admin/logout', { method: 'POST' });
      setAuthenticated(false);
      setCatalog({ categories: [], products: [] });
      setPromos([]);
    }, 'Вы вышли из панели.');
  };

  const handlePromoSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await runAction(async () => {
      const untilDate = promoForm.limitTime && promoForm.mode === 'date' && promoForm.untilDate
        ? new Date(`${promoForm.untilDate}T${promoForm.untilHour}:${promoForm.untilMinute}`)
        : null;
      const duration = promoForm.limitTime && promoForm.mode === 'duration' && promoForm.duration.trim() ? Number(promoForm.duration) * UNIT_MINUTES[promoForm.unit] : null;
      await apiRequest('/admin/promos', {
        method: 'POST',
        body: JSON.stringify({
          code: promoForm.code,
          type: promoForm.type,
          value: Number(promoForm.value),
          maxUses: promoForm.maxUses.trim() ? Number(promoForm.maxUses) : null,
          durationMinutes: duration,
          expiresAt: untilDate ? untilDate.toISOString() : null,
        }),
      });
      await loadPromos();
      setPromoForm(blankPromo);
    }, 'Промокод создан.');
  };

  const togglePromo = async (promo: AdminPromo) => {
    await runAction(async () => {
      await apiRequest(`/admin/promos/${promo.id}`, { method: 'PATCH', body: JSON.stringify({ active: !promo.active }) });
      await loadPromos();
    }, promo.active ? 'Промокод отключён.' : 'Промокод включён.');
  };

  const removePromo = async (promo: AdminPromo) => {
    if (!window.confirm(`Удалить промокод ${promo.code}?`)) return;
    await runAction(async () => {
      await apiRequest<void>(`/admin/promos/${promo.id}`, { method: 'DELETE' });
      await loadPromos();
    }, 'Промокод удалён.');
  };

  const handleCategorySubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await runAction(async () => {
      const original = catalog.categories.find((category) => category.id === editingCategoryId);
      const form = await withTranslations(categoryForm, original);
      if (form !== categoryForm) setCategoryForm(form);
      await apiRequest(`/admin/categories${editingCategoryId ? `/${editingCategoryId}` : ''}`, {
        method: editingCategoryId ? 'PUT' : 'POST',
        body: JSON.stringify(form),
      });
      await loadCatalog();
      await useMenuStore.getState().refresh();
      setCategoryForm(blankCategory);
      setEditingCategoryId(null);
    }, editingCategoryId ? 'Категория обновлена.' : 'Категория добавлена.');
  };

  const handleProductSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await runAction(async () => {
      const original = catalog.products.find((product) => product.id === editingProductId);
      const form = await withTranslations(productForm, original);
      if (form !== productForm) setProductForm(form);
      await apiRequest(`/admin/products${editingProductId ? `/${editingProductId}` : ''}`, {
        method: editingProductId ? 'PUT' : 'POST',
        body: JSON.stringify({ ...form, imageUrl: form.imageUrl.trim() || null }),
      });
      await loadCatalog();
      await useMenuStore.getState().refresh();
      setProductForm(blankProduct(catalog.categories[0]?.id ?? ''));
      setEditingProductId(null);
      setImagePreview('');
    }, editingProductId ? 'Блюдо обновлено.' : 'Блюдо добавлено.');
  };

  // Кнопка «Перевести»: перезаписывает английский и кыргызский текст свежим переводом.
  const translateCategory = async () => {
    if (!categoryForm.nameRu.trim()) {
      setError('Сначала напишите название на русском.');
      return;
    }
    setTranslating(true);
    setError('');
    setNotice('');
    try {
      const translation = await requestTranslation(categoryForm.nameRu);
      setCategoryForm((current) => ({ ...current, nameEn: translation.nameEn, nameKy: translation.nameKy }));
      setNotice('Перевод готов. Проверьте его и сохраните категорию.');
    } catch (translateError) {
      setError(translateError instanceof Error ? translateError.message : 'Не удалось перевести.');
    } finally {
      setTranslating(false);
    }
  };

  const translateProduct = async () => {
    if (!productForm.nameRu.trim()) {
      setError('Сначала напишите название блюда на русском.');
      return;
    }
    setTranslating(true);
    setError('');
    setNotice('');
    try {
      const translation = await requestTranslation(productForm.nameRu, productForm.descriptionRu);
      setProductForm((current) => ({ ...current, ...translation }));
      setNotice('Перевод готов. Проверьте его и сохраните блюдо.');
    } catch (translateError) {
      setError(translateError instanceof Error ? translateError.message : 'Не удалось перевести.');
    } finally {
      setTranslating(false);
    }
  };

  const handleImageSelect = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setImageUploadError('');
    if (file.size > 20 * 1024 * 1024) {
      setImageUploadError(t('admin.imageInputTooLarge'));
      return;
    }

    setImagePreview(URL.createObjectURL(file));
    setImageUploading(true);
    try {
      const compressed = await compressImage(file);
      const result = await uploadBinary<{ url: string }>('/admin/images', compressed);
      setProductForm((current) => ({ ...current, imageUrl: result.url }));
      setImagePreview(result.url);
    } catch (uploadError) {
      if (uploadError instanceof Error && uploadError.message === 'image-decode') {
        setImageUploadError(t('admin.imageDecodeError'));
      } else if (uploadError instanceof Error && uploadError.message === 'image-too-large') {
        setImageUploadError(t('admin.imageTooLarge'));
      } else {
        setImageUploadError(t('admin.imageUploadError'));
      }
    } finally {
      setImageUploading(false);
    }
  };

  const editCategory = (category: AdminCategory) => {
    setCategoryForm({
      nameRu: category.nameRu,
      nameEn: category.nameEn,
      nameKy: category.nameKy ?? '',
      active: category.active,
      sortOrder: category.sortOrder,
    });
    setEditingCategoryId(category.id);
  };

  const editProduct = (product: AdminProduct) => {
    setProductForm({
      categoryId: product.categoryId,
      nameRu: product.nameRu,
      nameEn: product.nameEn,
      nameKy: product.nameKy ?? '',
      descriptionRu: product.descriptionRu,
      descriptionEn: product.descriptionEn,
      descriptionKy: product.descriptionKy ?? '',
      priceKgs: product.priceKgs,
      imageUrl: product.imageUrl ?? '',
      available: product.available,
      active: product.active,
      sortOrder: product.sortOrder,
    });
    setImagePreview(product.imageUrl ?? '');
    setImageUploadError('');
    setEditingProductId(product.id);
  };

  const updateProduct = async (product: AdminProduct, changes: Partial<ProductForm>, successMessage: string) => {
    await runAction(async () => {
      await apiRequest(`/admin/products/${product.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          categoryId: product.categoryId,
          nameRu: product.nameRu,
          nameEn: product.nameEn,
          nameKy: product.nameKy ?? '',
          descriptionRu: product.descriptionRu,
          descriptionEn: product.descriptionEn,
          descriptionKy: product.descriptionKy ?? '',
          priceKgs: product.priceKgs,
          imageUrl: product.imageUrl,
          available: product.available,
          active: product.active,
          sortOrder: product.sortOrder,
          ...changes,
        }),
      });
      await loadCatalog();
      await useMenuStore.getState().refresh();
    }, successMessage);
  };

  const removeProduct = async (product: AdminProduct) => {
    if (!window.confirm(`Удалить блюдо «${product.nameRu}»?`)) return;
    await runAction(async () => {
      await apiRequest<void>(`/admin/products/${product.id}`, { method: 'DELETE' });
      await loadCatalog();
      await useMenuStore.getState().refresh();
    }, 'Блюдо удалено.');
  };

  const removeCategory = async (category: AdminCategory) => {
    if (!window.confirm(`Удалить категорию «${category.nameRu}»?`)) return;
    await runAction(async () => {
      await apiRequest<void>(`/admin/categories/${category.id}`, { method: 'DELETE' });
      await loadCatalog();
      await useMenuStore.getState().refresh();
    }, 'Категория удалена.');
  };

  if (checkingSession) {
    return <p className="px-5 py-16 text-center text-mute">Проверяем доступ…</p>;
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="mb-7 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold uppercase tracking-widest text-brand">GAIJIN SUSHI</p>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl">Панель администратора</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/" className="btn-secondary">
            <ArrowLeft size={18} />
            В меню
          </Link>
          {authenticated && (
            <button type="button" disabled={busy} onClick={handleLogout} className="btn-secondary">
              <LogOut size={18} />
              Выйти
            </button>
          )}
        </div>
      </div>

      {error && <p role="alert" className="mb-4 rounded-2xl bg-brand/10 px-4 py-3 font-semibold text-brand">{error}</p>}
      {notice && <p role="status" className="mb-4 rounded-2xl bg-green-500/10 px-4 py-3 font-semibold text-green-700">{notice}</p>}

      {!authenticated ? (
        <form onSubmit={handleLogin} className="mx-auto max-w-md rounded-3xl border border-line bg-surface p-5 sm:p-7">
          <h2 className="font-display text-xl">Вход</h2>
          <label className="mt-5 block text-sm font-bold">
            Логин
            <input
              required
              autoComplete="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              className="mt-2 h-12 w-full rounded-xl border border-line bg-bg px-3 outline-none focus:border-brand"
            />
          </label>
          <label className="mt-4 block text-sm font-bold">
            Пароль
            <input
              required
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-2 h-12 w-full rounded-xl border border-line bg-bg px-3 outline-none focus:border-brand"
            />
          </label>
          <button type="submit" disabled={busy} className="btn-primary mt-6 w-full">
            {busy ? 'Входим…' : 'Войти'}
          </button>
        </form>
      ) : (
        <div className="space-y-8">
          <section className="rounded-3xl border border-line bg-surface p-4 sm:p-6">
            <h2 className="mb-5 flex items-center gap-2 font-display text-xl"><Tag size={20} /> Промокоды</h2>
            <form onSubmit={handlePromoSubmit} className="grid gap-3 sm:grid-cols-2">
              <label className="admin-label">
                Код (пусто — создастся автоматически)
                <input
                  value={promoForm.code}
                  maxLength={32}
                  placeholder="например, SUSHI15"
                  onChange={(event) => setPromoForm({ ...promoForm, code: event.target.value.toUpperCase() })}
                  className="admin-input uppercase"
                />
              </label>
              <label className="admin-label">
                Тип скидки
                <select value={promoForm.type} onChange={(event) => setPromoForm({ ...promoForm, type: event.target.value as PromoForm['type'] })} className="admin-input">
                  <option value="PERCENT">Процент (%)</option>
                  <option value="FIXED">Фиксированная сумма (сом)</option>
                </select>
              </label>
              <label className="admin-label">
                {promoForm.type === 'PERCENT' ? 'Скидка, %' : 'Скидка, сом'}
                <input
                  required
                  type="number"
                  min="1"
                  max={promoForm.type === 'PERCENT' ? 100 : undefined}
                  step="1"
                  value={promoForm.value}
                  onChange={(event) => setPromoForm({ ...promoForm, value: event.target.value })}
                  className="admin-input"
                />
              </label>
              <label className="admin-label">
                Сколько раз можно использовать (пусто — без ограничений)
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={promoForm.maxUses}
                  onChange={(event) => setPromoForm({ ...promoForm, maxUses: event.target.value })}
                  className="admin-input"
                />
              </label>
              <div className="sm:col-span-2">
                <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
                  <input
                    type="checkbox"
                    checked={promoForm.limitTime}
                    onChange={(event) => setPromoForm({ ...promoForm, limitTime: event.target.checked })}
                  />
                  Ограничить по времени (иначе промокод бессрочный)
                </label>
                {promoForm.limitTime && (
                  <select aria-label="Способ задать срок" value={promoForm.mode} onChange={(event) => setPromoForm({ ...promoForm, mode: event.target.value as PromoForm['mode'] })} className="admin-input mt-2">
                    <option value="duration">Через указанное время</option>
                    <option value="date">До конкретной даты и времени</option>
                  </select>
                )}
                {promoForm.limitTime && promoForm.mode === 'date' && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <input
                      required
                      type="date"
                      aria-label="Дата окончания"
                      value={promoForm.untilDate}
                      onChange={(event) => setPromoForm({ ...promoForm, untilDate: event.target.value })}
                      className="admin-input min-w-0 flex-1"
                    />
                    <select aria-label="Часы (0–23)" value={promoForm.untilHour} onChange={(event) => setPromoForm({ ...promoForm, untilHour: event.target.value })} className="admin-input !w-auto">
                      {Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0')).map((h) => <option key={h} value={h}>{h}</option>)}
                    </select>
                    <span className="font-bold">:</span>
                    <select aria-label="Минуты" value={promoForm.untilMinute} onChange={(event) => setPromoForm({ ...promoForm, untilMinute: event.target.value })} className="admin-input !w-auto">
                      {Array.from({ length: 60 }, (_, m) => String(m).padStart(2, '0')).map((m) => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </div>
                )}
                {promoForm.limitTime && promoForm.mode === 'duration' && (
                  <div className="mt-2 flex gap-2">
                    <input
                      required
                      type="number"
                      min="1"
                      step="1"
                      aria-label="Срок действия"
                      placeholder="Сколько"
                      value={promoForm.duration}
                      onChange={(event) => setPromoForm({ ...promoForm, duration: event.target.value })}
                      className="admin-input min-w-0 flex-1"
                    />
                    <select aria-label="Единица срока" value={promoForm.unit} onChange={(event) => setPromoForm({ ...promoForm, unit: event.target.value as PromoForm['unit'] })} className="admin-input !w-auto">
                      <option value="minutes">минут</option>
                      <option value="hours">часов</option>
                      <option value="days">дней</option>
                    </select>
                  </div>
                )}
              </div>
              <button type="submit" disabled={busy} className="btn-primary sm:col-span-2">
                <Plus size={18} />
                Создать промокод
              </button>
            </form>

            <ul className="mt-5 divide-y divide-line">
              {promos.length === 0 && <li className="py-3 text-sm text-mute">Промокодов пока нет.</li>}
              {promos.map((promo) => {
                const status = promoStatus(promo);
                return (
                  <li key={promo.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="font-extrabold tracking-wide">
                        {promo.code}{' '}
                        <span className="font-bold text-brand">
                          {promo.type === 'PERCENT' ? `−${promo.value}%` : `−${promo.value.toLocaleString('ru-RU')} с`}
                        </span>
                      </p>
                      <p className="text-xs text-mute">
                        {status} · использовано {promo.usedCount}{promo.maxUses !== null ? ` из ${promo.maxUses}` : ' (без лимита)'}
                        {' · '}
                        {promo.expiresAt ? `до ${new Date(promo.expiresAt).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : 'бессрочный'}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button type="button" disabled={busy} onClick={() => void togglePromo(promo)} className="btn-secondary min-h-10">
                        {promo.active ? 'Отключить' : 'Включить'}
                      </button>
                      <button type="button" disabled={busy} onClick={() => void removePromo(promo)} className="icon-btn !h-10 !w-10 text-brand" aria-label={`Удалить ${promo.code}`}>
                        <Trash2 size={17} />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="rounded-3xl border border-line bg-surface p-4 sm:p-6">
            <div className="mb-5 flex items-center justify-between gap-3">
              <h2 className="font-display text-xl">Категории</h2>
              <span className="text-sm text-mute">Вошли как {username}</span>
            </div>
            <form onSubmit={handleCategorySubmit} className="grid gap-3 sm:grid-cols-2">
              <input
                required
                aria-label="Название категории на русском"
                placeholder="Название на русском"
                value={categoryForm.nameRu}
                onChange={(event) => setCategoryForm({ ...categoryForm, nameRu: event.target.value })}
                className="admin-input"
              />
              <button type="button" disabled={busy || translating} onClick={() => void translateCategory()} className="btn-secondary min-h-12">
                <Languages size={18} />
                {translating ? 'Переводим…' : 'Перевести с русского'}
              </button>
              <input
                aria-label="Название категории на английском"
                placeholder="English — заполнится автоматически"
                value={categoryForm.nameEn}
                onChange={(event) => setCategoryForm({ ...categoryForm, nameEn: event.target.value })}
                className="admin-input"
              />
              <input
                aria-label="Название категории на кыргызском"
                placeholder="Кыргызча — заполнится автоматически"
                value={categoryForm.nameKy}
                onChange={(event) => setCategoryForm({ ...categoryForm, nameKy: event.target.value })}
                className="admin-input"
              />
              <label className="flex min-h-12 items-center gap-2 text-sm font-semibold">
                <input
                  type="checkbox"
                  checked={categoryForm.active}
                  onChange={(event) => setCategoryForm({ ...categoryForm, active: event.target.checked })}
                />
                Показывать категорию в меню
              </label>
              <label className="admin-label">
                Порядок
                <input
                  type="number"
                  min="0"
                  value={categoryForm.sortOrder}
                  onChange={(event) => setCategoryForm({ ...categoryForm, sortOrder: Number(event.target.value) })}
                  className="admin-input"
                />
              </label>
              <div className="flex gap-2">
                <button type="submit" disabled={busy || translating} className="btn-primary flex-1">
                  {editingCategoryId ? <Save size={18} /> : <Plus size={18} />}
                  {editingCategoryId ? 'Сохранить категорию' : 'Добавить категорию'}
                </button>
                {editingCategoryId && (
                  <button type="button" onClick={() => { setEditingCategoryId(null); setCategoryForm(blankCategory); }} className="btn-secondary" aria-label="Отменить редактирование">
                    <X size={18} />
                  </button>
                )}
              </div>
            </form>
            <ul className="mt-5 divide-y divide-line">
              {catalog.categories.map((category) => (
                <li key={category.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <p className="font-bold">{category.nameRu} <span className="font-medium text-mute">/ {category.nameEn}{category.nameKy ? ` / ${category.nameKy}` : ''}</span></p>
                    <p className="text-xs text-mute">{category.active ? 'Опубликована' : 'Скрыта'}</p>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => editCategory(category)} className="btn-secondary min-h-10">Изменить</button>
                    <button type="button" disabled={busy} onClick={() => void removeCategory(category)} className="icon-btn !h-10 !w-10 text-brand" aria-label={`Удалить ${category.nameRu}`}>
                      <Trash2 size={17} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-3xl border border-line bg-surface p-4 sm:p-6">
            <h2 className="mb-5 font-display text-xl">{editingProductId ? 'Редактировать блюдо' : 'Добавить блюдо'}</h2>
            {catalog.categories.length === 0 ? (
              <p className="rounded-xl bg-brand/10 p-4 text-sm font-semibold text-brand">Сначала добавьте категорию.</p>
            ) : (
              <form onSubmit={handleProductSubmit} className="grid gap-3 sm:grid-cols-2">
                <label className="admin-label">
                  Название на русском
                  <input required value={productForm.nameRu} onChange={(event) => setProductForm({ ...productForm, nameRu: event.target.value })} className="admin-input" />
                </label>
                <label className="admin-label">
                  Описание на русском
                  <textarea rows={3} value={productForm.descriptionRu} onChange={(event) => setProductForm({ ...productForm, descriptionRu: event.target.value })} className="admin-input" />
                </label>
                <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
                  <button type="button" disabled={busy || translating} onClick={() => void translateProduct()} className="btn-secondary min-h-12">
                    <Languages size={18} />
                    {translating ? 'Переводим…' : 'Перевести с русского'}
                  </button>
                  <p className="text-xs text-mute">
                    При сохранении пустые переводы заполнятся сами, а если вы изменили русский текст — обновятся. Перевод, который вы поправили вручную в этой же правке, останется как есть.
                  </p>
                </div>
                <label className="admin-label">
                  Название на английском
                  <input value={productForm.nameEn} onChange={(event) => setProductForm({ ...productForm, nameEn: event.target.value })} className="admin-input" />
                </label>
                <label className="admin-label">
                  Название на кыргызском
                  <input value={productForm.nameKy} onChange={(event) => setProductForm({ ...productForm, nameKy: event.target.value })} className="admin-input" />
                </label>
                <label className="admin-label">
                  Описание на английском
                  <textarea rows={3} value={productForm.descriptionEn} onChange={(event) => setProductForm({ ...productForm, descriptionEn: event.target.value })} className="admin-input" />
                </label>
                <label className="admin-label">
                  Описание на кыргызском
                  <textarea rows={3} value={productForm.descriptionKy} onChange={(event) => setProductForm({ ...productForm, descriptionKy: event.target.value })} className="admin-input" />
                </label>
                <label className="admin-label">
                  Цена (сом)
                  <input required type="number" min="1" step="1" value={productForm.priceKgs || ''} onChange={(event) => setProductForm({ ...productForm, priceKgs: Number(event.target.value) })} className="admin-input" />
                </label>
                <label className="admin-label">
                  Категория
                  <select required value={productForm.categoryId} onChange={(event) => setProductForm({ ...productForm, categoryId: event.target.value })} className="admin-input">
                    {catalog.categories.map((category) => <option key={category.id} value={category.id}>{category.nameRu}</option>)}
                  </select>
                </label>
                <div className="space-y-3 sm:col-span-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      ref={imageInput}
                      type="file"
                      accept="image/*"
                      onChange={(event) => void handleImageSelect(event)}
                      className="sr-only"
                      aria-label={t('admin.uploadImage')}
                    />
                    <button
                      type="button"
                      onClick={() => imageInput.current?.click()}
                      disabled={imageUploading}
                      className="btn-secondary min-h-12"
                    >
                      <ImagePlus size={19} />
                      {imageUploading ? t('admin.imageUploading') : t('admin.uploadImage')}
                    </button>
                    {imageUploading && <span role="status" className="text-sm text-mute">{t('admin.imageUploading')}</span>}
                  </div>
                  {imageUploadError && <p role="alert" className="text-sm font-semibold text-brand">{imageUploadError}</p>}
                  {(imagePreview || productForm.imageUrl) && (
                    <ProductImage
                      src={imagePreview || productForm.imageUrl}
                      alt={t('admin.imagePreview')}
                      className="h-40 w-full rounded-2xl sm:max-w-xs"
                    />
                  )}
                  <label className="admin-label">
                    Ссылка на фото
                    <input
                      type="text"
                      placeholder="https://… или /menu/photo.jpg"
                      value={productForm.imageUrl}
                      onChange={(event) => {
                        setProductForm({ ...productForm, imageUrl: event.target.value });
                        setImagePreview('');
                      }}
                      className="admin-input"
                    />
                  </label>
                </div>
                <label className="admin-label">
                  Порядок в меню
                  <input type="number" min="0" value={productForm.sortOrder} onChange={(event) => setProductForm({ ...productForm, sortOrder: Number(event.target.value) })} className="admin-input" />
                </label>
                <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
                  <input type="checkbox" checked={productForm.available} onChange={(event) => setProductForm({ ...productForm, available: event.target.checked })} />
                  Блюдо доступно для заказа
                </label>
                <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
                  <input type="checkbox" checked={productForm.active} onChange={(event) => setProductForm({ ...productForm, active: event.target.checked })} />
                  Показывать блюдо в меню
                </label>
                <div className="flex gap-2 sm:col-span-2">
                  <button type="submit" disabled={busy || imageUploading || translating} className="btn-primary flex-1">
                    {editingProductId ? <Save size={18} /> : <Plus size={18} />}
                    {editingProductId ? 'Сохранить блюдо' : 'Добавить блюдо'}
                  </button>
                  {editingProductId && (
                    <button type="button" onClick={() => { setEditingProductId(null); setProductForm(blankProduct(catalog.categories[0]?.id ?? '')); setImagePreview(''); setImageUploadError(''); }} className="btn-secondary" aria-label="Отменить редактирование">
                      <X size={18} />
                    </button>
                  )}
                </div>
              </form>
            )}

            <div className="mt-6 space-y-3">
              {catalog.products.map((product) => (
                <article key={product.id} className="rounded-2xl border border-line bg-bg p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="font-extrabold">{product.nameRu} <span className="font-medium text-mute">/ {product.nameEn}{product.nameKy ? ` / ${product.nameKy}` : ''}</span></h3>
                      <p className="mt-1 text-sm text-mute">{product.category.nameRu} · {product.priceKgs.toLocaleString('ru-RU')} с</p>
                      <p className="mt-1 text-xs font-bold text-brand">
                        {!product.active ? 'Скрыто' : product.available ? 'Доступно' : 'Временно нет в наличии'}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" disabled={busy} onClick={() => void updateProduct(product, { available: !product.available }, product.available ? 'Блюдо отмечено как временно недоступное.' : 'Блюдо снова доступно.')} className="btn-secondary min-h-10">
                        {product.available ? 'Нет в наличии' : 'Снова доступно'}
                      </button>
                      <button type="button" onClick={() => editProduct(product)} className="btn-secondary min-h-10">Изменить</button>
                      <button type="button" disabled={busy} onClick={() => void updateProduct(product, { active: !product.active }, product.active ? 'Блюдо скрыто из меню.' : 'Блюдо опубликовано.')} className="btn-secondary min-h-10">
                        {product.active ? 'Скрыть' : 'Показать'}
                      </button>
                      <button type="button" disabled={busy} onClick={() => void removeProduct(product)} className="icon-btn !h-10 !w-10 text-brand" aria-label={`Удалить ${product.nameRu}`}>
                        <Trash2 size={17} />
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
