import { adminDb, rows, session } from "@/lib/supabase";
import { CURRENCIES } from "@/lib/stages";
import { Field, Input, Select, Textarea } from "@/components/fields";
import { Submit } from "@/components/Submit";
import { Shell } from "@/components/Shell";
import { Empty, Sheet, SheetButton, TopBar } from "@/components/ui";
import { deletePayMethod, savePayMethod } from "./actions";

export const dynamic = "force-dynamic";

type Method = { id: string; currency: string; name: string; details: string; link: string | null };

// How clients pay, per currency. Every project in that currency shows these on its Pay sheet.
export default async function PayDetails() {
  const db = await adminDb();
  const { login } = await session();
  const methods = rows(await db.from("pay_methods").select("id, currency, name, details, link").order("position").order("created_at")) as Method[];

  const form = (m?: Method) => (
    <form action={savePayMethod.bind(null, m?.id ?? null)} className="flex flex-col gap-4">
      <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-3">
        <Field label="Currency">
          <Select name="currency" defaultValue={m?.currency ?? "KES"}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select>
        </Field>
        <Field label="Name"><Input name="name" required maxLength={80} defaultValue={m?.name} placeholder="M-Pesa Paybill" /></Field>
      </div>
      <Field label="Details" hint={'One per line. "Label: value" lines get a Copy button for the value.'}>
        <Textarea name="details" rows={5} maxLength={1000} defaultValue={m?.details} placeholder={"Paybill: 000000\nAccount: your business name"} />
      </Field>
      <Field label="Payment link (optional)" hint="A card or PayPal checkout page. Clients get a Pay with button.">
        <Input name="link" inputMode="url" autoCapitalize="none" maxLength={500} defaultValue={m?.link ?? ""} placeholder="https://" />
      </Field>
      <Submit pending="Saving…">{m ? "Save changes" : "Add"}</Submit>
    </form>
  );

  return (
    <Shell items={[{ href: "/", label: "Projects", icon: "home", exact: true }, { href: "/due", label: "Schedule", icon: "calendar" }, { href: "/pay", label: "Pay details", icon: "wallet" }]} who={login}>
      <div className="flex max-w-3xl flex-col gap-5">
        <TopBar title="Pay details"><SheetButton target="add-method" label="Add a way to pay" dark /></TopBar>
        <p className="text-muted">Clients see these when they tap Pay, for projects billed in that currency. After paying they send you the reference, and you mark the payment paid once the money is in.</p>

        {CURRENCIES.map((cur) => {
          const list = methods.filter((m) => m.currency === cur);
          return (
            <section key={cur} className="flex flex-col gap-3">
              <h2 className="px-1 text-lg font-semibold">{cur}</h2>
              {list.length === 0 ? <Empty icon="wallet">No way to pay in {cur} yet. Clients billed in {cur} are told to ask you in Messages.</Empty> : (
                <ul className="flex flex-col gap-3">
                  {list.map((m) => (
                    <li key={m.id} className="rounded-[24px] bg-card p-4">
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="font-medium">{m.name}</h3>
                        <div className="flex shrink-0 items-center gap-3">
                          <button popoverTarget={`edit-${m.id}`} className="text-sm text-muted underline underline-offset-2">Edit</button>
                          <details className="text-right">
                            <summary className="cursor-pointer list-none text-sm text-muted underline underline-offset-2">Delete</summary>
                            <form action={deletePayMethod.bind(null, m.id)} className="mt-2"><Submit look="danger" pending="Deleting…" className="!py-2">Delete for good</Submit></form>
                          </details>
                        </div>
                      </div>
                      {m.details && <p className="mt-1 whitespace-pre-wrap text-sm text-muted">{m.details}</p>}
                      {m.link && <p className="mt-1 break-all text-sm text-faint">{m.link}</p>}
                      <Sheet id={`edit-${m.id}`} title={`Edit ${m.name}`}>{form(m)}</Sheet>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
      <Sheet id="add-method" title="Add a way to pay">{form()}</Sheet>
    </Shell>
  );
}
