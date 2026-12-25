"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { importProductsAction, type ImportOutcome } from "@/app/actions";
import { normalizeBarcode } from "@/lib/products";
import { dict, type Locale } from "@/lib/i18n";
import { localizeMessage } from "@/lib/messages";
import { Icon } from "./icon";
import { Badge, Notice } from "./ui";

type Cell = unknown;
type Rows = Cell[][];
type Mapping = { name: number; stock: number; minStock: number; price: number; barcode: number };
type ParsedRow = {
  line: number;
  name: string;
  stock: number;
  minStock: number;
  purchasePrice: number;
  barcode: string;
  errors: string[];
};

const NONE = -1;
const LIMIT = 500;

const NAME_KEYS = ["назван", "наимен", "номенклат", "товар", "name", "product"];
const STOCK_KEYS = ["остат", "колич", "кол-во", "qty", "stock", "quantity"];
const MIN_KEYS = ["минимум", "минимальн", "мин.", "min"];
const PRICE_KEYS = ["цена", "закуп", "стоим", "price", "cost"];
const BARCODE_KEYS = ["штрих", "баркод", "barcode", "ean"];

const norm = (v: Cell) => String(v ?? "").toLowerCase().replace(/ё/g, "е").trim();

function findColumn(header: Cell[], keys: string[]) {
  return header.findIndex((h) => {
    const value = norm(h);
    return value.length > 0 && keys.some((k) => value.includes(k));
  });
}

function detect(header: Cell[]): Mapping {
  // «Минимальный остаток» содержит слово «остаток», поэтому для остатка
  // пропускаем колонки, похожие на минимум.
  const stock = header.findIndex((h) => {
    const value = norm(h);
    return value.length > 0
      && !MIN_KEYS.some((k) => value.includes(k))
      && STOCK_KEYS.some((k) => value.includes(k));
  });
  const purchase = findColumn(header, ["закуп", "приход", "себестоим"]);
  return {
    name: findColumn(header, NAME_KEYS),
    stock,
    minStock: findColumn(header, MIN_KEYS),
    price: purchase >= 0 ? purchase : findColumn(header, PRICE_KEYS),
    barcode: findColumn(header, BARCODE_KEYS),
  };
}

function toInt(value: Cell): number {
  if (typeof value === "number") return Number.isFinite(value) ? Math.trunc(value) : NaN;
  const s = String(value ?? "").trim().replace(/\u00a0/g, " ");
  if (!s) return 0;
  if (/^-/.test(s)) return NaN;
  const digits = s.replace(/[^\d]/g, "");
  if (!digits) return NaN;
  return Number(digits);
}

function decodeText(buf: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    // Excel на Windows часто сохраняет CSV в Windows-1251.
    return new TextDecoder("windows-1251").decode(buf);
  }
}

function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const lineEnd = src.indexOf("\n");
  const firstLine = lineEnd >= 0 ? src.slice(0, lineEnd) : src;
  const count = (ch: string) => firstLine.split(ch).length - 1;
  const delimiters = [",", ";", "\t"];
  const delimiter = delimiters.sort((a, b) => count(b) - count(a))[0];

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++; } else { quoted = false; }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(cell); cell = "";
    } else if (ch === "\n") {
      row.push(cell); rows.push(row); row = []; cell = "";
    } else if (ch !== "\r") {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ""));
}

export function ImportProducts({ existingNames, locale = "ru" }: { existingNames: string[]; locale?: Locale }) {
  const d = dict[locale].importProducts;
  const existing = useMemo(() => new Set(existingNames.map((n) => n.trim().toLowerCase())), [existingNames]);
  const [fileName, setFileName] = useState("");
  const [data, setData] = useState<Rows | null>(null);
  const [hasHeader, setHasHeader] = useState(true);
  const [columns, setColumns] = useState<Mapping>({ name: NONE, stock: NONE, minStock: NONE, price: NONE, barcode: NONE });
  const [fileError, setFileError] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportOutcome | null>(null);
  const [pending, startTransition] = useTransition();

  const columnCount = useMemo(
    () => (data ? Math.max(1, ...data.map((r) => r.length)) : 0),
    [data],
  );

  const labels = useMemo(() => {
    if (!data) return [] as string[];
    if (!hasHeader) return Array.from({ length: columnCount }, (_, i) => `${d.column} ${i + 1}`);
    return Array.from({ length: columnCount }, (_, i) => String(data[0]?.[i] ?? "").trim() || `${d.column} ${i + 1}`);
  }, [data, hasHeader, columnCount, d.column]);

  const body = useMemo(() => (data ? data.slice(hasHeader ? 1 : 0) : []), [data, hasHeader]);

  const parsed = useMemo<ParsedRow[]>(() => {
    if (!data || columns.name === NONE) return [];
    const seen = new Set<string>();
    const seenBarcode = new Set<string>();
    return body.map((row, index) => {
      const line = hasHeader ? index + 2 : index + 1;
      const name = String(row[columns.name] ?? "").trim();
      const stock = columns.stock === NONE ? 0 : toInt(row[columns.stock]);
      const minStock = columns.minStock === NONE ? 0 : toInt(row[columns.minStock]);
      const purchasePrice = columns.price === NONE ? 0 : toInt(row[columns.price]);
      const barcode = normalizeBarcode(columns.barcode === NONE ? "" : row[columns.barcode]) ?? "";
      const errors: string[] = [];
      const key = name.toLowerCase();

      if (!name) errors.push(d.errors.noName);
      else if (name.length > 120) errors.push(d.errors.longName);
      else if (seen.has(key)) errors.push(d.errors.duplicateName);
      else if (existing.has(key)) errors.push(d.errors.existingName);
      if (name) seen.add(key);

      if (columns.stock !== NONE && (!Number.isSafeInteger(stock) || stock < 0)) errors.push(d.errors.stockInt);
      if (columns.minStock !== NONE && (!Number.isSafeInteger(minStock) || minStock < 0)) errors.push(d.errors.minInt);
      if (columns.price !== NONE && (!Number.isSafeInteger(purchasePrice) || purchasePrice < 0)) errors.push(d.errors.priceInt);
      if (barcode.length > 64) errors.push(d.errors.longBarcode);
      else if (barcode && seenBarcode.has(barcode)) errors.push(d.errors.duplicateBarcode);
      if (barcode) seenBarcode.add(barcode);

      return { line, name, stock, minStock, purchasePrice, barcode, errors };
    });
  }, [data, body, columns, hasHeader, existing, d]);

  const valid = parsed.filter((r) => r.errors.length === 0);
  const invalid = parsed.filter((r) => r.errors.length > 0);
  const tooMany = valid.length > LIMIT;
  const nameReady = columns.name !== NONE;

  async function onFile(file: File | undefined) {
    if (!file) return;
    setFileError(""); setResult(null); setData(null); setBusy(true);
    try {
      const lower = file.name.toLowerCase();
      let rows: Rows;
      if (lower.endsWith(".csv")) {
        rows = parseCsv(decodeText(await file.arrayBuffer()));
      } else if (lower.endsWith(".xlsx")) {
        const mod = await import("read-excel-file");
        rows = (await mod.default(file)) as Rows;
      } else {
        setFileError(d.errors.badFormat);
        return;
      }
      if (rows.length === 0) { setFileError(d.errors.emptyFile); return; }
      setFileName(file.name);
      setHasHeader(true);
      setColumns(detect(rows[0]));
      setData(rows);
    } catch {
      setFileError(d.errors.readError);
    } finally {
      setBusy(false);
    }
  }

  function downloadTemplate() {
    const csv = "\uFEFFНазвание;Остаток;Минимум;Цена;Штрихкод\r\nПрофиль белый 60 мм;120;30;45000;4601234567890\r\nСтеклопакет 4-16-4;40;10;120000;\r\n";
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "skladno-import-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  function submit() {
    if (!valid.length || tooMany) return;
    startTransition(async () => {
      const outcome = await importProductsAction(
        valid.map((r) => ({
          name: r.name,
          stock: r.stock,
          minStock: r.minStock,
          purchasePrice: r.purchasePrice,
          barcode: r.barcode,
          line: r.line,
        })),
      );
      setResult(outcome);
    });
  }

  function reset() {
    setFileName(""); setData(null); setResult(null); setFileError("");
    setColumns({ name: NONE, stock: NONE, minStock: NONE, price: NONE, barcode: NONE });
  }

  return (
    <div className="grid">
      <section className="card card-pad">
        <div style={{ display: "flex", gap: 14, alignItems: "flex-start", flexWrap: "wrap" }}>
          <span className="step-num">1</span>
          <div style={{ flex: 1, minWidth: 220 }}>
            <h2 style={{ fontSize: 16 }}>{d.step1}</h2>
            <p className="small muted" style={{ marginTop: 4 }}>{d.step1Text}</p>
            <div className="filters" style={{ marginTop: 14 }}>
              <label className="btn btn-primary" style={{ cursor: "pointer" }}>
                <Icon name="download" size={16} />
                {busy ? d.reading : data ? d.chooseAnother : d.chooseFile}
                <input
                  type="file"
                  accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  onChange={(e) => onFile(e.target.files?.[0])}
                  style={{ display: "none" }}
                />
              </label>
              <button type="button" className="btn" onClick={downloadTemplate}>
                <Icon name="download" size={16} /> {d.downloadTemplate}
              </button>
              {fileName ? <Badge tone="info">{fileName}</Badge> : null}
            </div>
            {fileError ? <Notice tone="warn">{fileError}</Notice> : null}
          </div>
        </div>
      </section>

      {data ? (
        <section className="card card-pad">
          <div style={{ display: "flex", gap: 14, alignItems: "flex-start", flexWrap: "wrap" }}>
            <span className="step-num">2</span>
            <div style={{ flex: 1, minWidth: 220 }}>
              <h2 style={{ fontSize: 16 }}>{d.step2}</h2>
              <p className="small muted" style={{ marginTop: 4 }}>{d.step2Text}</p>
              <label className="check-line" style={{ marginTop: 12 }}>
                <input type="checkbox" checked={hasHeader} onChange={(e) => setHasHeader(e.target.checked)} />
                {d.hasHeader}
              </label>
              <div className="form-row" style={{ marginTop: 14 }}>
                <div className="field">
                  <label>{d.nameLabel}</label>
                  <select className="select" value={columns.name} onChange={(e) => setColumns({ ...columns, name: Number(e.target.value) })}>
                    <option value={NONE}>{d.noneName}</option>
                    {labels.map((label, i) => <option key={i} value={i}>{label}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label>{d.stockLabel}</label>
                  <select className="select" value={columns.stock} onChange={(e) => setColumns({ ...columns, stock: Number(e.target.value) })}>
                    <option value={NONE}>{d.noneStock}</option>
                    {labels.map((label, i) => <option key={i} value={i}>{label}</option>)}
                  </select>
                </div>
              </div>
              <div className="form-row" style={{ marginTop: 12 }}>
                <div className="field">
                  <label>{d.minLabel}</label>
                  <select className="select" value={columns.minStock} onChange={(e) => setColumns({ ...columns, minStock: Number(e.target.value) })}>
                    <option value={NONE}>{d.noneMin}</option>
                    {labels.map((label, i) => <option key={i} value={i}>{label}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label>{d.priceLabel}</label>
                  <select className="select" value={columns.price} onChange={(e) => setColumns({ ...columns, price: Number(e.target.value) })}>
                    <option value={NONE}>{d.nonePrice}</option>
                    {labels.map((label, i) => <option key={i} value={i}>{label}</option>)}
                  </select>
                </div>
              </div>
              <div className="form-row" style={{ marginTop: 12 }}>
                <div className="field">
                  <label>{d.barcodeLabel}</label>
                  <select className="select" value={columns.barcode} onChange={(e) => setColumns({ ...columns, barcode: Number(e.target.value) })}>
                    <option value={NONE}>{d.noneBarcode}</option>
                    {labels.map((label, i) => <option key={i} value={i}>{label}</option>)}
                  </select>
                </div>
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {data && nameReady ? (
        <section className="card">
          <div className="card-head">
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span className="step-num">3</span>
                <h2>{d.step3}</h2>
              </div>
              <p>{d.step3Text}</p>
            </div>
            <div className="right">
              <button type="button" className="btn btn-ghost btn-sm" onClick={reset}>{d.reset}</button>
            </div>
          </div>

          <div className="card-body">
            <div className="chips" style={{ marginBottom: 12 }}>
              <span className="chip plain">{d.totalRows} <b>{parsed.length}</b></span>
              <span className="chip plain">{d.ready}: <b className="qty-in">{valid.length}</b></span>
              <span className="chip plain">{d.withErrors} <b className="qty-out">{invalid.length}</b></span>
            </div>

            {tooMany ? <Notice tone="warn">{d.tooMany.replace("{limit}", String(LIMIT))}</Notice> : null}
            {!tooMany && invalid.length > 0 ? <Notice tone="warn">{d.invalidNotice}</Notice> : null}

            <div className="table-wrap" style={{ marginTop: 12, border: "1px solid var(--line)", borderRadius: 12 }}>
              <table className="compact">
                <thead>
                  <tr>
                    <th>{d.thLine}</th>
                    <th>{d.thName}</th>
                    <th className="right">{d.thStock}</th>
                    <th className="right">{d.thMin}</th>
                    <th className="right">{d.thPrice}</th>
                    <th>{d.thBarcode}</th>
                    <th>{d.thStatus}</th>
                  </tr>
                </thead>
                <tbody>
                  {parsed.slice(0, 100).map((r) => (
                    <tr key={r.line}>
                      <td className="muted num">{r.line}</td>
                      <td className="strong">{r.name || "—"}</td>
                      <td className="right num">{Number.isFinite(r.stock) ? r.stock : "—"}</td>
                      <td className="right num">{Number.isFinite(r.minStock) ? r.minStock : "—"}</td>
                      <td className="right num">{Number.isFinite(r.purchasePrice) ? r.purchasePrice : "—"}</td>
                      <td className="muted num">{r.barcode || "—"}</td>
                      <td>
                        {r.errors.length === 0 ? (
                          <Badge tone="success"><span className="dot" />{d.ready}</Badge>
                        ) : (
                          <span className="small" style={{ color: "var(--red)" }}>{r.errors.join("; ")}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {parsed.length > 100 ? <p className="small muted" style={{ marginTop: 8 }}>{d.shownFirst.replace("{count}", String(parsed.length))}</p> : null}

            <div className="notice" style={{ marginTop: 14 }}>
              <Icon name="alert" size={16} className="ico" />
              <div>{d.notice}</div>
            </div>

            <div style={{ marginTop: 14, display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button type="button" className="btn btn-primary btn-lg" onClick={submit} disabled={pending || valid.length === 0 || tooMany}>
                <Icon name="download" size={17} />
                {pending
                  ? d.importing
                  : d.importButton
                      .replace("{count}", String(valid.length))
                      .replace("{word}", valid.length === 1 ? d.productOne : locale === "uz" ? d.productMany : d.productFew)}
              </button>
              <Link href="/products" className="btn btn-lg">{d.cancel}</Link>
            </div>
          </div>
        </section>
      ) : null}

      {data && !nameReady ? (
        <section className="card card-pad">
          <Notice tone="warn">{d.noNameNotice}</Notice>
        </section>
      ) : null}

      {result ? (
        <section className="card card-pad" style={{ borderColor: result.errors.length ? "#f0dcc0" : "var(--green-100)" }}>
          <div style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
            <span className="list-ico in"><Icon name="check" size={18} /></span>
            <div style={{ flex: 1 }}>
              <h2 style={{ fontSize: 16 }}>{d.doneTitle}</h2>
              <p className="small muted" style={{ marginTop: 4 }}>
                {d.doneText.replace("{created}", String(result.created)).replace("{stocked}", String(result.stocked))}
              </p>
              {result.errors.length > 0 ? (
                <>
                  <p className="small" style={{ marginTop: 10, color: "var(--red)" }}>{d.notImported.replace("{count}", String(result.errors.length))}</p>
                  <ul className="small" style={{ margin: "8px 0 0", paddingLeft: 18, color: "var(--red)" }}>
                    {result.errors.slice(0, 20).map((e, i) => (
                      <li key={i}>{d.errorRow.replace("{row}", String(e.row)).replace("{message}", localizeMessage(e.message, locale))}</li>
                    ))}
                  </ul>
                </>
              ) : null}
              <div style={{ marginTop: 14, display: "flex", gap: 10, flexWrap: "wrap" }}>
                <Link href="/products" className="btn btn-primary">{d.openProducts}</Link>
                <button type="button" className="btn" onClick={reset}>{d.importMore}</button>
              </div>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
