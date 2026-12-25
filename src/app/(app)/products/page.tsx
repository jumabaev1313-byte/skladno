import Link from "next/link";
import { prisma } from "@/lib/db";
import { need } from "@/lib/session";
import { addProductAction } from "@/app/actions";
import { Flash, type SP } from "@/components/flash";
import { Icon } from "@/components/icon";
import { Empty, Notice, PageHead, StatusBadge } from "@/components/ui";
import { dict } from "@/lib/i18n";
import { getLocale } from "@/lib/locale";
import { fmtMoney, isLow, plural, str } from "@/lib/format";
import { getAvailableStockMap } from "@/lib/reservations";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: SP }) {
  const u = await need();
  const locale = await getLocale();
  const d = dict[locale].products;
  const w = (n: number, forms: readonly [string, string, string]) => (locale === "uz" ? forms[0] : plural(n, forms));
  const other = locale === "uz" ? "Boshqa" : "Другое";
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
    const c = p.category || other;
    categories.set(c, (categories.get(c) ?? 0) + 1);
  }

  const lowAll = active.filter((p) => isLow(p.stock?.quantity ?? 0, p.minStock));

  let list = showArchived ? archived : active;
  if (cat) list = list.filter((p) => (p.category || other) === cat);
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
        title={showArchived ? d.archiveTitle : d.title}
        subtitle={d.subtitle}
      >
        <a href={exportHref} className="btn"><Icon name="download" size={18} /> {d.export}</a>
        <Link href="/products/import" className="btn"><Icon name="download" size={18} /> {d.import}</Link>
        <a href="#add" className="btn btn-soft"><Icon name="plus" size={18} /> {d.add}</a>
      </PageHead>

      <Flash sp={searchParams} locale={locale} />

      <div className="chips" style={{ marginBottom: 14 }} aria-label={d.title}>
        <Link href={qs({ cat: undefined, filter: undefined })} className={`chip${!cat && !onlyLow && !showArchived ? " active" : ""}`}>
          {d.all} <span className="count">{active.length}</span>
        </Link>
        {[...categories.entries()].map(([name, count]) => (
          <Link key={name} href={qs({ cat: name, filter: undefined })} className={`chip${cat === name && !showArchived ? " active" : ""}`}>
            {name} <span className="count">{count}</span>
          </Link>
        ))}
        <Link href={qs({ filter: onlyLow ? undefined : "low", cat: undefined })} className={`chip${onlyLow ? " active" : ""}`}>
          <Icon name="alert" size={16} /> {d.low} <span className="count">{lowAll.length}</span>
        </Link>
        {archived.length > 0 ? (
          <Link href={qs({ filter: showArchived ? undefined : "archived", cat: undefined })} className={`chip${showArchived ? " active" : ""}`}>
            <Icon name="archive" size={16} /> {d.archive} <span className="count">{archived.length}</span>
          </Link>
        ) : null}
      </div>

      {showArchived ? (
        <Notice icon="archive">{d.archiveNotice}</Notice>
      ) : null}

      <section className="card" style={showArchived ? { marginTop: 16 } : undefined}>
        <div className="card-head" style={{ paddingBottom: 14 }}>
          <form method="get" action="/products" className="filters" style={{ flex: 1 }} role="search">
            {cat && <input type="hidden" name="cat" value={cat} />}
            {onlyLow && <input type="hidden" name="filter" value="low" />}
            {showArchived && <input type="hidden" name="filter" value="archived" />}
            <div className="search-box grow">
              <Icon name="search" size={18} className="ico" />
              <label className="visually-hidden" htmlFor="product-search">{d.search}</label>
              <input id="product-search" className="input" name="q" defaultValue={q} placeholder={d.searchPlaceholder} />
            </div>
            <button className="btn" type="submit">{d.find}</button>
            {q && <Link href={qs({ q: undefined })} className="btn btn-ghost">{d.reset}</Link>}
          </form>
        </div>

        {list.length === 0 ? (
          <Empty
            title={showArchived ? d.emptyArchive : all.length ? d.emptySearch : d.emptyAll}
            text={showArchived ? d.emptyArchiveText : all.length ? d.emptySearchText : d.emptyAllText}
            icon={showArchived ? "archive" : "box"}
            action={
              showArchived ? (
                <Link href="/products" className="btn">{d.backToProducts}</Link>
              ) : all.length ? (
                <Link href={qs({ q: undefined, cat: undefined, filter: undefined })} className="btn">{d.showAll}</Link>
              ) : (
                <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
                  <a href="#add" className="btn btn-primary">{d.addFirst}</a>
                  <Link href="/products/import" className="btn">{d.importFirst}</Link>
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
                    <th>{d.thName}</th>
                    <th>{d.thCode}</th>
                    <th>{d.thCategory}</th>
                    <th>{d.thUnit}</th>
                    <th className="right">{d.thStock}</th>
                    <th className="right">{d.thAvailable}</th>
                    <th className="right">{d.thMin}</th>
                    <th className="right">{d.thSum}</th>
                    <th>{d.thStatus}</th>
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
                        <td data-label={d.thName}>
                          <Link href={`/products/${p.id}`} className="strong" style={{ textDecoration: "underline", textUnderlineOffset: 3 }}>
                            {p.name}
                          </Link>
                        </td>
                        <td data-label={d.thCode} className="muted num">{p.code || "—"}</td>
                        <td data-label={d.thCategory}>{p.category ? <span className="badge neutral">{p.category}</span> : <span className="muted">{d.other}</span>}</td>
                        <td data-label={d.thUnit} className="muted">{p.unit}</td>
                        <td data-label={d.thStock} className="right num strong" style={low ? { color: "var(--amber)" } : undefined}>{qty}</td>
                        <td data-label={d.thAvailable} className="right num" title={stock?.reserved ? `${d.reserved}: ${stock.reserved}` : undefined}>
                          {p.isArchived ? "—" : available}
                          {stock?.reserved ? <span className="small muted"> ({d.reserved} {stock.reserved})</span> : null}
                        </td>
                        <td data-label={d.thMin} className="right num muted">{p.minStock}</td>
                        <td data-label={d.thSum} className="right num">{p.purchasePrice ? fmtMoney(qty * p.purchasePrice, locale) : <span className="muted">—</span>}</td>
                        <td data-label={d.thStatus}>
                          {p.isArchived
                            ? <StatusBadge tone="neutral" label={d.statusArchived} icon="archive" />
                            : low
                              ? <StatusBadge tone="warn" label={d.statusLow} />
                              : <StatusBadge tone="success" label={d.statusOk} />}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="card-body" style={{ paddingTop: 12, paddingBottom: 14 }}>
              <span className="small muted">{d.shown} {list.length} {d.of} {w(total, dict[locale].dashboard.productsWord)}. {d.availableHint}</span>
            </div>
          </>
        )}
      </section>

      <details className="panel" id="add" style={{ marginTop: 16 }}>
        <summary><Icon name="plus" size={18} /> <span className="chev">▶</span> {d.addTitle}</summary>
        <div className="panel-body">
          <p className="muted" style={{ margin: "0 0 14px", fontSize: 14 }}>
            {d.addLead}
          </p>
          <form action={addProductAction} className="form">
            <div className="form-row three">
              <div className="field">
                <label htmlFor="name">{d.name} {d.required}</label>
                <input id="name" className="input" name="name" placeholder={locale === "uz" ? "Masalan, Profil oq 60 mm" : "Например, Профиль белый 60 мм"} required />
              </div>
              <div className="field">
                <label htmlFor="code">{d.code}</label>
                <input id="code" className="input" name="code" placeholder="PR-060" />
              </div>
              <div className="field">
                <label htmlFor="barcode">{d.barcode}</label>
                <input id="barcode" className="input" name="barcode" placeholder="4601234567890" maxLength={64} />
              </div>
            </div>
            <div className="form-row three">
              <div className="field">
                <label htmlFor="category">{d.category}</label>
                <input id="category" className="input" name="category" list="cats" placeholder={locale === "uz" ? "Profil" : "Профиль"} />
                <datalist id="cats">
                  {[...categories.keys()].map((c) => <option key={c} value={c} />)}
                  {(locale === "uz"
                    ? ["Profil", "Armatura", "Plomba", "Mahkamlagich", "Sarf materiallari", "List", "Qadoq"]
                    : ["Профиль", "Фурнитура", "Уплотнитель", "Крепёж", "Расходники", "Лист", "Упаковка"]
                  ).map((c) => <option key={c} value={c} />)}
                </datalist>
              </div>
              <div className="field">
                <label htmlFor="unit">{d.unit}</label>
                <input id="unit" className="input" name="unit" placeholder={locale === "uz" ? "dona, m, kg, to'plam" : "шт., м, кг, компл."} />
              </div>
              <div className="field">
                <label htmlFor="minStock">{d.minStock}</label>
                <input id="minStock" className="input" name="minStock" type="number" min="0" step="1" placeholder="0" inputMode="numeric" />
              </div>
            </div>
            <div className="form-row">
              <div className="field">
                <label htmlFor="baseUnit">{d.baseUnit}</label>
                <input id="baseUnit" className="input" name="baseUnit" placeholder={locale === "uz" ? "dona, m, kg" : "шт., м, кг"} defaultValue={locale === "uz" ? "dona" : "шт."} />
              </div>
              <div className="field">
                <label htmlFor="unitConversions">{d.conversions}</label>
                <input id="unitConversions" className="input" name="unitConversions" placeholder={locale === "uz" ? "qadoq=10, quti=50" : "упаковка=10, коробка=50"} />
                <div className="field-hint">{d.conversionsHint}</div>
              </div>
            </div>
            <div className="field" style={{ maxWidth: 280 }}>
              <label htmlFor="initial">{d.initial}</label>
              <input id="initial" className="input" name="initial" type="number" min="0" step="1" placeholder="0" inputMode="numeric" />
            </div>
            <div className="form-row three">
              <div className="field">
                <label htmlFor="targetStock">{d.target}</label>
                <input id="targetStock" className="input" name="targetStock" type="number" min="0" step="1" placeholder={locale === "uz" ? "Masalan, 100" : "Например, 100"} inputMode="numeric" />
              </div>
              <div className="field">
                <label htmlFor="purchasePrice">{d.purchasePrice}</label>
                <input id="purchasePrice" className="input" name="purchasePrice" inputMode="numeric" placeholder="45000" />
              </div>
              <div className="field">
                <label htmlFor="salePrice">{d.salePrice}</label>
                <input id="salePrice" className="input" name="salePrice" inputMode="numeric" placeholder="60000" />
              </div>
            </div>
            <Notice icon="alert">
              {d.notice}
            </Notice>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button className="btn btn-soft" type="submit">{d.save}</button>
            </div>
          </form>
        </div>
      </details>
    </>
  );
}
