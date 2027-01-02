"use client";

import { useActionState } from "react";
import { createPlanLinkAction, type CreatePlanLinkActionState } from "@/app/actions";
import { CopyLinkButton } from "@/components/copy-link-button";

const initial: CreatePlanLinkActionState = { code: null, error: null };

export function CreatePlanLinkForm({
  plans,
  companies,
  labels,
}: {
  plans: string[];
  companies: Array<{ id: string; name: string }>;
  labels: {
    plan: string;
    months: string;
    amount: string;
    company: string;
    anyCompany: string;
    note: string;
    submit: string;
    pending: string;
    createdTitle: string;
    copy: string;
    copied: string;
    lifetime: string;
    planNames: Record<string, string>;
  };
}) {
  const [state, formAction, pending] = useActionState(createPlanLinkAction, initial);

  // Код показывается только в локальном состоянии после действия (без URL/логов/БД/куки).
  // После обновления страницы состояние сбрасывается — повторного показа нет.
  return (
    <>
      {state.error ? (
        <div className="flash err" role="alert" style={{ marginBottom: 12 }}>
          <span>{state.error}</span>
        </div>
      ) : null}
      {state.code ? (
        <div className="notice" style={{ marginBottom: 16, display: "block" }}>
          <p className="small">{labels.createdTitle}</p>
          <div style={{ margin: "10px 0 12px", wordBreak: "break-all" }}>
            <code>{`/activate/${state.code}`}</code>
          </div>
          <CopyLinkButton path={`/activate/${state.code}`} label={labels.copy} copiedLabel={labels.copied} />
        </div>
      ) : null}

      <form action={formAction} className="form">
        <div className="form-row">
          <div className="field">
            <label>{labels.plan}</label>
            <select className="select" name="plan" defaultValue={plans[0] ?? "start"} required>
              {plans.map((p) => (
                <option key={p} value={p}>{labels.planNames[p] ?? p}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>{labels.months}</label>
            <input className="input" name="months" type="number" min={1} max={120} step={1} defaultValue={1} required />
          </div>
        </div>
        <div className="form-row">
          <div className="field">
            <label>{labels.amount}</label>
            <input className="input" name="amount" type="text" inputMode="numeric" placeholder="150000" required />
          </div>
          <div className="field">
            <label>{labels.company}</label>
            <select className="select" name="companyId" defaultValue="">
              <option value="">{labels.anyCompany}</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="field">
          <label>{labels.note}</label>
          <input className="input" name="note" type="text" maxLength={500} />
        </div>
        <p className="small muted">{labels.lifetime}</p>
        <div>
          <button className="btn btn-primary" type="submit" disabled={pending}>
            {pending ? labels.pending : labels.submit}
          </button>
        </div>
      </form>
    </>
  );
}
