import { Icon } from "./icon";
import { dict, type Locale } from "@/lib/i18n";
import { getLocale } from "@/lib/locale";
import { localizeMessage } from "@/lib/messages";

export type SP = Promise<Record<string, string | string[] | undefined>>;

export async function Flash({ sp, locale }: { sp: SP; locale?: Locale }) {
  const p = await sp;
  const loc = locale ?? (await getLocale());
  const e = typeof p.e === "string" ? localizeMessage(p.e, loc) : "";
  const ok = typeof p.ok === "string" ? localizeMessage(p.ok, loc) : "";
  const dup = typeof p.dup === "string" ? localizeMessage(p.dup, loc) : "";
  return (
    <>
      {dup && (
        <div className="flash err">
          <Icon name="alert" size={16} />
          <span>{dup}</span>
        </div>
      )}
      {e && (
        <div className="flash err">
          <Icon name="alert" size={16} />
          <span>{e}</span>
        </div>
      )}
      {ok && (
        <div className="flash ok">
          <Icon name="check" size={16} />
          <span>{ok === "1" ? dict[loc].common.done : ok}</span>
        </div>
      )}
    </>
  );
}
