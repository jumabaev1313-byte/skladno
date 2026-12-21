import Link from "next/link";
import { prisma } from "@/lib/db";
import { need } from "@/lib/session";
import { addProductAction } from "@/app/actions";
import { Flash, type SP } from "@/components/flash";
import { Icon } from "@/components/icon";
import { Badge, Empty, Notice, PageHead } from "@/components/ui";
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
      <PageHead title={showArchived ? "Архив товаров" : "Товары и остатки"} subtitle="Все материалы, актуальные остатки и пороги закупки — в одном месте.">
        <Link href="/products/import" className="btn"><Icon name="download" size={16} /> Импорт из Excel</Link>
        <a href="#add" className="btn btn-primary"><Icon name="plus" size={16} /> Добавить товар</a>
        <a href={exportHref} className="btn"><Icon name="download" size={16} /> Экспорт</a>
      </PageHead>

      <Flash sp={searchParams} />

      <div className="chips" style={{ marginBottom: 14 }}>
        <Link href={qs({ cat: undefined, filter: undefined })} className={`chip${!cat && !onlyLow && !showArchived ? " active" : ""}`}>
          Все товары <span className="count">{active.length}</span>
        </Link>
        {[...categories.entries()].map(([name, count]) => (
          <Link key={name} href={qs({ cat: name, filter: undefined })} className={`chip${cat === name && !showArchived ? " active" : ""}`}>
            {name} <span className="count">{count}</span>
          </Link>
        ))}
        <Link href={qs({ filter: onlyLow ? undefined : "low", cat: undefined })} className={`chip${onlyLow ? " active" : ""}`}>
          <Icon name="alert" size={14} /> Ниже минимума <span className="count">{lowAll.length}</span>
        </Link>
        {archived.length > 0 ? (
          <Link href={qs({ filter: showArchived ? undefined : "archived", cat: undefined })} className={`chip${showArchived ? " active" : ""}`}>
            <Icon name="archive" size={14} /> Архив <span className="count">{archived.length}</span>
          </Link>
        ) : null}
      </div>

      {showArchived ? (
        <Notice icon="archive">Архивные товары скрыты из остатков, бота и выбора при операциях, но история движений и отчёты сохраняются.</Notice>
      ) : null}

      <section className="card" style={showArchived ? { marginTop: 16 } : undefined}>
        <div className="card-head" style={{ paddingBottom: 14 }}>
          <form method="get" action="/products" className="filters" style={{ flex: 1 }}>
            {cat && <input type="hidden" name="cat" value={cat} />}
            {onlyLow && <input type="hidden" name="filter" value="low" />}
            {showArchived && <input type="hidden" name="filter" value="archived" />}
            <div className="search-box grow">
              <Icon name="search" size={16} className="ico" />
              <input className="input" name="q" defaultValue={q} placeholder="Поиск по названию или коду товара" />
            </div>
            <button className="btn">Найти</button>
            {q && <Link href={qs({ q: undefined })} className="btn btn-ghost">Сбросить</Link>}
          </form>
        </div>

        {list.length === 0 ? (
          <Empty
            title={showArchived ? "Архив пуст" : all.length ? "Ничего не найдено" : "Товаров пока нет"}
            text={showArchived ? "Сюда попадают товары, снятые с работы." : all.length ? "Измените запрос или выберите другую категорию." : "Добавьте первый товар — остаток можно ввести сразу."}
            icon={showArchived ? "archive" : "box"}
            action={
              showArchived ? (
                <Link href="/products" className="btn">Вернуться к товарам</Link>
              ) : all.length ? null : (
                <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
                  <a href="#add" className="btn btn-primary">Добавить товар</a>
                  <Link href="/products/import" className="btn">Импортировать из Excel</Link>
                </div>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Наименование</th>
                    <th>Код</th>
                    <th>Категория</th>
                    <th>Ед. изм.</th>
                    <th className="right">Остаток</th>
                    <th className="right">Доступно</th>
                    <th className="right">Минимум</th>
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
                        <td><Link href={`/products/${p.id}`} className="strong">{p.name}</Link></td>
                        <td className="muted num">{p.code || "—"}</td>
                        <td>{p.category ? <span className="badge neutral">{p.category}</span> : <span className="muted">Другое</span>}</td>
                        <td className="muted">{p.unit}</td>
                        <td className={`right num strong`} style={low ? { color: "var(--amber)" } : undefined}>{qty}</td>
                        <td className="right num" title={stock?.reserved ? `В резерве: ${stock.reserved}` : undefined}>
                          {p.isArchived ? "—" : available}
                          {stock?.reserved ? <span className="small muted"> / {stock.reserved} р.</span> : null}
                        </td>
                        <td className="right num muted">{p.minStock}</td>
                        <td className="right num">{p.purchasePrice ? fmtMoney(qty * p.purchasePrice) : <span className="muted">—</span>}</td>
                        <td>
                          {p.isArchived ? <Badge tone="neutral"><span className="dot" />Архив</Badge> : low ? <Badge tone="warn"><span className="dot" />Ниже минимума</Badge> : <Badge tone="success"><span className="dot" />В наличии</Badge>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="card-body" style={{ paddingTop: 12, paddingBottom: 14 }}>
              <span className="small muted">Показано {list.length} из {productsWord(total)}. Доступно = остаток минус резервы активных заказов.</span>
            </div>
          </>
        )}
      </section>

      <details className="panel" id="add" style={{ marginTop: 16 }}>
        <summary><Icon name="plus" size={16} /> <span className="chev">▶</span> Добавить товар</summary>
        <div className="panel-body">
          <form action={addProductAction} className="form">
            <div className="form-row three">
              <div className="field">
                <label>Название *</label>
                <input className="input" name="name" placeholder="Например, Профиль белый 60 мм" required />
              </div>
              <div className="field">
                <label>Код</label>
                <input className="input" name="code" placeholder="PR-060" />
              </div>
              <div className="field">
                <label>Штрихкод</label>
                <input className="input" name="barcode" placeholder="4601234567890" maxLength={64} />
              </div>
            </div>
            <div className="form-row three">
              <div className="field">
                <label>Категория</label>
                <input className="input" name="category" list="cats" placeholder="Профиль" />
                <datalist id="cats">
                  {[...categories.keys()].map((c) => <option key={c} value={c} />)}
                  {["Профиль", "Армирование", "Стеклопакеты", "Фурнитура", "Уплотнители", "Крепёж", "Расходники"].map((c) => <option key={c} value={c} />)}
                </datalist>
              </div>
              <div className="field">
                <label>Единица измерения</label>
                <input className="input" name="unit" placeholder="шт., м, кг, компл." />
              </div>
              <div className="field">
                <label>Минимальный остаток</label>
                <input className="input" name="minStock" type="number" min="0" step="1" placeholder="0" />
              </div>
            </div>
            <div className="form-row">
              <div className="field">
                <label>Базовая единица / Asosiy birlik</label>
                <input className="input" name="baseUnit" placeholder="шт., м, кг" defaultValue="шт." />
              </div>
              <div className="field">
                <label>Коэффициенты / Koeffitsiyentlar</label>
                <input className="input" name="unitConversions" placeholder="упаковка=10, метр=2, хлыст=6" />
                <div className="small muted">Одна строка на единицу: сколько базовых единиц в одной единице ввода. Дроби отклоняются.</div>
              </div>
            </div>
            <div className="field" style={{ maxWidth: 240 }}>
              <label>Начальный остаток</label>
              <input className="input" name="initial" type="number" min="0" step="1" placeholder="0" />
            </div>
            <div className="form-row three">
              <div className="field">
                <label>Целевой запас</label>
                <input className="input" name="targetStock" type="number" min="0" step="1" placeholder="Например, 100" />
              </div>
              <div className="field">
                <label>Цена закупки, сум</label>
                <input className="input" name="purchasePrice" inputMode="numeric" placeholder="45000" />
              </div>
              <div className="field">
                <label>Цена продажи, сум</label>
                <input className="input" name="salePrice" inputMode="numeric" placeholder="60000" />
              </div>
            </div>
            <div className="notice" style={{ maxWidth: 620 }}>
              <Icon name="alert" size={16} className="ico" />
              <div>Если указать начальный остаток, автоматически создастся приход с пометкой «Начальный остаток». Цена нужна для стоимости остатка и плана закупок.</div>
            </div>
            <div><button className="btn btn-primary">Добавить товар</button></div>
          </form>
        </div>
      </details>
    </>
  );
}
