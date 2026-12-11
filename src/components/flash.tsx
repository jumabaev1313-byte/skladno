import { Icon } from "./icon";

export type SP = Promise<Record<string, string | string[] | undefined>>;

export async function Flash({ sp }: { sp: SP }) {
  const p = await sp;
  const e = typeof p.e === "string" ? p.e : "";
  const ok = typeof p.ok === "string" ? p.ok : "";
  return (
    <>
      {e && (
        <div className="flash err">
          <Icon name="alert" size={16} />
          <span>{e}</span>
        </div>
      )}
      {ok && (
        <div className="flash ok">
          <Icon name="check" size={16} />
          <span>{ok === "1" ? "Готово" : ok}</span>
        </div>
      )}
    </>
  );
}
