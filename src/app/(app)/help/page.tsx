import Link from "next/link";
import { need } from "@/lib/session";
import { Icon } from "@/components/icon";
import { PageHead } from "@/components/ui";
import { dict } from "@/lib/i18n";
import { getLocale } from "@/lib/locale";

export const dynamic = "force-dynamic";

const HREFS = ["/products", "/orders", "/staff", "/new"];

export default async function Page() {
  await need();
  const locale = await getLocale();
  const d = dict[locale].help;
  return (
    <>
      <PageHead title={d.title} subtitle={d.subtitle} />

      <div className="two-col">
        <div className="grid">
          {d.steps.map((s, i) => (
            <section key={s.title} className="card card-pad">
              <div style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
                <span className="product-emoji" style={{ width: 42, height: 42, borderRadius: 11 }}><b>{i + 1}</b></span>
                <div style={{ flex: 1 }}>
                  <div className="strong">{s.title}</div>
                  <p className="small muted" style={{ marginTop: 4 }}>{s.text}</p>
                  <Link href={HREFS[i]} className="btn btn-sm btn-soft" style={{ marginTop: 12 }}>{s.cta} <Icon name="chevronRight" size={14} /></Link>
                </div>
              </div>
            </section>
          ))}
        </div>

        <div className="grid">
          <section className="card card-pad">
            <div className="section-title" style={{ margin: "0 0 10px" }}><h2>{d.stockTitle}</h2></div>
            <p className="small muted">{d.stockText}</p>
          </section>
          <section className="card card-pad">
            <div className="section-title" style={{ margin: "0 0 10px" }}><h2>{d.rolesTitle}</h2></div>
            <dl className="kv">
              <dt>{d.roleOwner}</dt><dd>{d.roleOwnerText}</dd>
              <dt>{d.roleWarehouse}</dt><dd>{d.roleWarehouseText}</dd>
              <dt>{d.roleProduction}</dt><dd>{d.roleProductionText}</dd>
              <dt>{d.roleManager}</dt><dd>{d.roleManagerText}</dd>
            </dl>
          </section>
          <section className="card card-pad">
            <div className="section-title" style={{ margin: "0 0 10px" }}><h2>{d.needHelpTitle}</h2></div>
            <p className="small muted">{d.needHelpText}</p>
            <Link href="/settings" className="btn btn-sm" style={{ marginTop: 12 }}>{d.settingsBtn}</Link>
          </section>
        </div>
      </div>
    </>
  );
}
