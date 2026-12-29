import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { errorText, formatMoney, methodLabel, parseMoney, today } from './format';
import { PAYMENT_METHODS, type PaymentInput, type PaymentMethod } from '../finance/types';
import type { Cell, Table } from './reports';
import { toXlsx } from './xlsx';

export function useLoad<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T>();
  const [failed, setFailed] = useState(false);
  const fn = useRef(load);
  const reload = useCallback(async () => {
    try { setData(await fn.current()); setFailed(false); } catch { setFailed(true); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  return { data, failed, reload };
}

export const Loading = ({ failed, retry }: { failed: boolean; retry: () => void }) => failed
  ? <div role="alert" className="card">تعذر تحميل البيانات. <button onClick={retry}>إعادة المحاولة</button></div>
  : <p role="status">جارٍ التحميل…</p>;

export function Tabs<K extends string>({ tabs, value, onChange }: { tabs: Record<K, string>; value: K; onChange: (k: K) => void }) {
  return (
    <nav className="tabs no-print">
      {(Object.keys(tabs) as K[]).map((k) => (
        <button key={k} type="button" aria-current={k === value ? 'page' : undefined} onClick={() => onChange(k)}>{tabs[k]}</button>
      ))}
    </nav>
  );
}

export const Stats = ({ items }: { items: [string, ReactNode][] }) => (
  <dl className="stats">{items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
);

/** Submits once at a time; resets only after a confirmed save. */
export function Form({ title, submit, onSubmit, children }: {
  title: string; submit: string; children: ReactNode;
  onSubmit: (f: FormData) => Promise<string | void>;
}) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  async function handle(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true); setMsg(undefined);
    try {
      const problem = await onSubmit(new FormData(form));
      if (problem) setMsg({ ok: false, text: problem });
      else { form.reset(); setMsg({ ok: true, text: 'تم الحفظ.' }); }
    } catch (err) { setMsg({ ok: false, text: errorText(err) }); }
    setBusy(false);
  }
  return (
    <form className="card" onSubmit={handle}>
      <h2>{title}</h2>
      {children}
      {msg && <p role={msg.ok ? 'status' : 'alert'}>{msg.text}</p>}
      <button className="primary" disabled={busy}>{busy ? 'جارٍ الحفظ…' : submit}</button>
    </form>
  );
}

const show = (c: Cell) => (typeof c === 'object' ? formatMoney(c.money) : c);

function download(t: Table) {
  const url = URL.createObjectURL(new Blob([toXlsx(t)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url; a.download = `${t.title}.xlsx`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Phone-friendly table: each row is a card with labelled values; prints as a real table (save as PDF). */
export function Report({ table }: { table: Table }) {
  return (
    <section className="card report">
      <h2>{table.title}</h2>
      <div className="actions no-print">
        <button type="button" onClick={() => window.print()}>تصدير PDF</button>
        <button type="button" onClick={() => download(table)}>تصدير Excel</button>
      </div>
      <table>
        <thead><tr>{table.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>
          {table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} data-label={table.columns[j]}>{show(c)}</td>)}</tr>)}
        </tbody>
        {table.totals && <tfoot><tr>{table.totals.map((c, j) => <td key={j} data-label={table.columns[j]}>{show(c)}</td>)}</tr></tfoot>}
      </table>
      {!table.rows.length && <p>لا توجد بيانات.</p>}
    </section>
  );
}

/** Amount, date, method and operation number, shared by the owner request and the admin payment. */
export function PaymentFields({ includeProof = true }: { includeProof?: boolean } = {}) {
  const [method, setMethod] = useState<PaymentMethod>('cash');
  return (<>
    <label>المبلغ (جنيه)<input name="amount" inputMode="decimal" required /></label>
    <label>تاريخ الدفع<input name="date" type="date" max={today()} defaultValue={today()} required /></label>
    <label>طريقة الدفع<select name="method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
      {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{methodLabel[m]}</option>)}
    </select></label>
    <label>رقم العملية<input name="reference" dir="ltr" required={method !== 'cash'} /></label>
    {includeProof && <label>صورة إثبات الدفع (اختياري)<input name="proof" type="file" accept="image/*" /></label>}
  </>);
}

export function readPayment(f: FormData): PaymentInput | null {
  const amount = parseMoney(String(f.get('amount')));
  if (!amount) return null;
  return {
    amount, paidAt: String(f.get('date')), method: String(f.get('method')) as PaymentMethod,
    reference: String(f.get('reference') ?? ''),
  };
}
