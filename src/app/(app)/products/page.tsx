import Link from "next/link";
import { prisma } from "@/lib/db";
import { need } from "@/lib/session";
import { addProductAction } from "@/app/actions";
import { Flash, type SP } from "@/components/flash";
import { Icon } from "@/components/icon";
import { Empty, Notice, PageHead, StatusBadge } from "@/components/ui";
import { fmtMoney, isLow, productsWord, str } from "@/lib/format";
import { getAvailableStockMap } from "@/lib/reservations";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: SP }) {
  const u = await need();
  const sp = await searchParams;
  const q = str(sp.q).trim().toLowerCase();
  const cat = str(sp.cat);
  const onlyLow = str(sp.filter) === "low";
  const showArchived = str(sp.filter) === "archived";

  const all = await prisma.product.findMany({
    where: { companyId: u.companyId },
    include: { stock: true },
    orderBy: { name: "asc" },
  });
  const active = all.filter((p) => !p.isArchived);
  const archived = all.filter((p) => p.isArchived);
  const availableMap = await getAvailableStockMap(u.companyId, active.map((p) => p.id));

  const categories = new Map<string, number>();
  for (const p of active) {
    const c = p.category || "Другое";
    categories.set(c, (categories.get(c) ?? 0) + 1);
  }

  const lowAll = active.filter((p) => isLow(p.stock?.quantity ?? 0, p.minStock));

  let list = showArchived ? archived : active;
  if (cat) list = list.filter((p) => (p.category || "Другое") === cat);
  if (onlyLow) list = list.filter((p) => isLow(p.stock?.quantity ?? 0, p.minStock));
  if (q) list = list.filter((p) => p.name.toLowerCase().includes(q) || (p.code ?? "").toLowerCase().includes(q));

  const qs = (patch: Record<string, string | undefined>) => {
    const s = new URLSearchParams();
    if (q) s.set("q", q);
    if (cat) s.set("cat", cat);
    if (onlyLow) s.set("filter", "low");
    if (showArchived) s.set("filter", "archived");
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) s.delete(k);
      else s.set(k, v);
    }
    const out = s.toString();
    return out ? `/products?${out}` : "/products";
  };

  const total = showArchived ? archived.length : active.length;
  const exportHref = "/api/export/products";

  return (
    <>
      <PageHead
        title={showArchived ? "Архив товаров" : "Товары и остатки"}
        subtitle="Понятный список: что есть на складе, что заканчивается и что нужно купить."
      >
        <a href={exportHref} className="btn"><Icon name="download" size={18} /> Экспорт</a>
        <Link href="/products/import" className="btn"><Icon name="download" size={18} /> Импорт из Excel</Link>
        <a href="#add" className="btn btn-soft"><Icon name="plus" size={18} /> Добавить товар</a>
      </PageHead>

      <Flash sp={searchParams} />

      <div className="chips" style={{ marginBottom: 14 }} aria-label="Фильтры по товарам">
        <Link href={qs({ cat: undefined, filter: undefined })} className={`chip${!cat && !onlyLow && !showArchived ? " active" : ""}`}>
          Все товары <span className="count">{active.length}</span>
        </Link>
        {[...categories.entries()].map(([name, count]) => (
          <Link key={name} href={qs({ cat: name, filter: undefined })} className={`chip${cat === name && !showArchived ? " active" : ""}`}>
            {name} <span className="count">{count}</span>
          </Link>
        ))}
        <Link href={qs({ filter: onlyLow ? undefined : "low", cat: undefined })} className={`chip${onlyLow ? " active" : ""}`}>
          <Icon name="alert" size={16} /> Заканчиваются <span className="count">{lowAll.length}</span>
        </Link>
        {archived.length > 0 ? (
          <Link href={qs({ filter: showArchived ? undefined : "archived", cat: undefined })} className={`chip${showArchived ? " active" : ""}`}>
            <Icon name="archive" size={16} /> Архив <span className="count">{archived.length}</span>
          </Link>
        ) : null}
      </div>

      {showArchived ? (
        <Notice icon="archive">Архивные товары скрыты из остатков, но их можно вернуть, открыть карточку и посмотреть историю.</Notice>
      ) : null}

      <section className="card" style={showArchived ? { marginTop: 16 } : undefined}>
        <div className="card-head" style={{ paddingBottom: 14 }}>
          <form method="get" action="/products" className="filters" style={{ flex: 1 }} role="search">
            {cat && <input type="hidden" name="cat" value={cat} />}
            {onlyLow && <input type="hidden" name="filter" value="low" />}
            {showArchived && <input type="hidden" name="filter" value="archived" />}
            <div className="search-box grow">
              <Icon name="search" size={18} className="ico" />
              <label className="visually-hidden" htmlFor="product-search">Поиск товара</label>
              <input id="product-search" className="input" name="q" defaultValue={q} placeholder="Поиск по названию или коду / nomi yoki kod" />
            </div>
            <button className="btn" type="submit">Найти</button>
            {q && <Link href={qs({ q: undefined })} className="btn btn-ghost">Сбросить</Link>}
          </form>
        </div>

        {list.length === 0 ? (
          <Empty
            title={showArchived ? "В архиве пусто" : all.length ? "Ничего не найдено" : "Товаров пока нет"}
            text={showArchived ? "Здесь появятся товары, которые вы убрали в архив." : all.length ? "Попробуйте другой запрос или уберите фильтр." : "Добавьте первый товар — после этого можно вести приход, расход и остатки."}
            icon={showArchived ? "archive" : "box"}
            action={
              showArchived ? (
                <Link href="/products" className="btn">Вернуться к товарам</Link>
              ) : all.length ? (
                <Link href={qs({ q: undefined, cat: undefined, filter: undefined })} className="btn">Показать все товары</Link>
              ) : (
                <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
                  <a href="#add" className="btn btn-primary">Добавить первый товар</a>
                  <Link href="/products/import" className="btn">Импортировать из Excel</Link>
                </div>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap cards-mobile">
              <table className="table-cards">
                <thead>
                  <tr>
                    <th>Название</th>
                    <th>Код</th>
                    <th>Категория</th>
                    <th>Ед. изм.</th>
                    <th className="right">Остаток</th>
                    <th className="right">Доступно</th>
                    <th className="right">Мин. остаток</th>
                    <th className="right">Сумма</th>
                    <th>Статус</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((p) => {
                    const qty = p.stock?.quantity ?? 0;
                    const stock = availableMap.get(p.id);
                    const available = stock?.available ?? qty;
                    const low = isLow(qty, p.minStock) && !p.isArchived;
                    return (
                      <tr key={p.id} className="clickable">
                        <td data-label="Название">
                          <Link href={`/products/${p.id}`} className="strong" style={{ textDecoration: "underline", textUnderlineOffset: 3 }}>
                            {p.name}
                          </Link>
                        </td>
                        <td data-label="Код" className="muted num">{p.code || "—"}</td>
                        <td data-label="Категория">{p.category ? <span className="badge neutral">{p.category}</span> : <span className="muted">Другое</span>}</td>
                        <td data-label="Ед. изм." className="muted">{p.unit}</td>
                        <td data-label="Остаток" className={`right num strong`} style={low ? { color: "var(--amber)" } : undefined}>{qty}</td>
                        <td data-label="Доступно" className="right num" title={stock?.reserved ? `В резерве: ${stock.reserved}` : undefined}>
                          {p.isArchived ? "—" : available}
                          {stock?.reserved ? <span className="small muted"> (резерв {stock.reserved})</span> : null}
                        </td>
                        <td data-label="Мин. остаток" className="right num muted">{p.minStock}</td>
                        <td data-label="Сумма" className="right num">{p.purchasePrice ? fmtMoney(qty * p.purchasePrice) : <span className="muted">—</span>}</td>
                        <td data-label="Статус">
                          {p.isArchived
                            ? <StatusBadge tone="neutral" label="В архиве" icon="archive" />
                            : low
                              ? <StatusBadge tone="warn" label="Мало на складе" />
                              : <StatusBadge tone="success" label="В норме" />}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="card-body" style={{ paddingTop: 12, paddingBottom: 14 }}>
              <span className="small muted">Показано {list.length} из {productsWord(total)}. «Доступно» = остаток минус резерв под активные заказы.</span>
            </div>
          </>
        )}
      </section>

      <details className="panel" id="add" style={{ marginTop: 16 }}>
        <summary><Icon name="plus" size={18} /> <span className="chev">▶</span> Добавить товар</summary>
        <div className="panel-body">
          <p className="muted" style={{ margin: "0 0 14px", fontSize: 14 }}>
            Заполните название. Остальные поля можно добавить позже.
          </p>
          <form action={addProductAction} className="form">
            <div className="form-row three">
              <div className="field">
                <label htmlFor="name">Название *</label>
                <input id="name" className="input" name="name" placeholder="Например, Профиль белый 60 мм" required />
              </div>
              <div className="field">
                <label htmlFor="code">Код (необязательно)</label>
                <input id="code" className="input" name="code" placeholder="PR-060" />
              </div>
              <div className="field">
                <label htmlFor="barcode">Штрихкод (необязательно)</label>
                <input id="barcode" className="input" name="barcode" placeholder="4601234567890" maxLength={64} />
              </div>
            </div>
            <div className="form-row three">
              <div className="field">
                <label htmlFor="category">Категория</label>
                <input id="category" className="input" name="category" list="cats" placeholder="Профиль" />
                <datalist id="cats">
                  {[...categories.keys()].map((c) => <option key={c} value={c} />)}
                  {["Профиль", "Фурнитура", "Уплотнитель", "Крепёж", "Расходники", "Лист", "Упаковка"].map((c) => <option key={c} value={c} />)}
                </datalist>
              </div>
              <div className="field">
                <label htmlFor="unit">Единица измерения</label>
                <input id="unit" className="input" name="unit" placeholder="шт., м, кг, компл." />
              </div>
              <div className="field">
                <label htmlFor="minStock">Минимальный остаток</label>
                <input id="minStock" className="input" name="minStock" type="number" min="0" step="1" placeholder="0" inputMode="numeric" />
              </div>
            </div>
            <div className="form-row">
              <div className="field">
                <label htmlFor="baseUnit">Базовая единица / Asosiy birlik</label>
                <input id="baseUnit" className="input" name="baseUnit" placeholder="шт., м, кг" defaultValue="шт." />
              </div>
              <div className="field">
                <label htmlFor="unitConversions">Коэффициенты / Koeffitsiyentlar</label>
                <input id="unitConversions" className="input" name="unitConversions" placeholder="упаковка=10, коробка=50" />
                <div className="field-hint">Сколько базовых единиц в одной упаковке/коробке. Можно оставить пустым.</div>
              </div>
            </div>
            <div className="field" style={{ maxWidth: 280 }}>
              <label htmlFor="initial">Начальный остаток</label>
              <input id="initial" className="input" name="initial" type="number" min="0" step="1" placeholder="0" inputMode="numeric" />
            </div>
            <div className="form-row three">
              <div className="field">
                <label htmlFor="targetStock">Желаемый запас</label>
                <input id="targetStock" className="input" name="targetStock" type="number" min="0" step="1" placeholder="Например, 100" inputMode="numeric" />
              </div>
              <div className="field">
                <label htmlFor="purchasePrice">Цена закупки, сум</label>
                <input id="purchasePrice" className="input" name="purchasePrice" inputMode="numeric" placeholder="45000" />
              </div>
              <div className="field">
                <label htmlFor="salePrice">Цена продажи, сум</label>
                <input id="salePrice" className="input" name="salePrice" inputMode="numeric" placeholder="60000" />
              </div>
            </div>
            <Notice icon="alert">
              Если укажете начальный остаток, система автоматически создаст приход. Цена нужна для отчётов и списка закупок.
            </Notice>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button className="btn btn-soft" type="submit">Сохранить товар</button>
            </div>
          </form>
        </div>
      </details>
    </>
  );
}
