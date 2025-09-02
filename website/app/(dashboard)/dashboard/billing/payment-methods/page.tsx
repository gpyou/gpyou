"use client";

import { useEffect, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Method = { id: string; brand: string; last4: string; exp: string; default: boolean };

export default function PaymentMethodsPage() {
  const [methods, setMethods] = useState<Method[]>([]);

  useEffect(() => {
    // TODO: GET /api/billing/payment-methods
    setMethods([
      { id: "pm_1", brand: "visa", last4: "4242", exp: "04/27", default: true },
      { id: "pm_2", brand: "mastercard", last4: "4444", exp: "08/28", default: false },
    ]);
  }, []);

  function setDefault(id: string) {
    // TODO: POST /api/billing/payment-methods/:id/default
    setMethods((m) => m.map((x) => ({ ...x, default: x.id === id })));
  }

  function remove(id: string) {
    // TODO: DELETE /api/billing/payment-methods/:id
    setMethods((m) => m.filter((x) => x.id !== id));
  }

  function add() {
    // TODO: POST /api/billing/payment-methods/setup-intent
    alert("Open card collection modal (mock).");
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ dashboard: "Dashboard", billing: "Billing", ["payment-methods"]: "Payment methods" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Payment methods</h1>

          <button onClick={add} className="mt-6 rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">
            Add payment method
          </button>

          <div className="mt-4 overflow-x-auto rounded-2xl border border-neutral-800">
            <table className="w-full min-w-[720px] table-fixed border-collapse text-sm">
              <thead className="bg-neutral-900/60 text-left text-neutral-300">
                <tr>{["Brand", "Card", "Exp", "Default", ""].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {methods.map((m) => (
                  <tr key={m.id} className="border-t border-neutral-800">
                    <td className="px-4 py-3 uppercase">{m.brand}</td>
                    <td className="px-4 py-3">•••• {m.last4}</td>
                    <td className="px-4 py-3">{m.exp}</td>
                    <td className="px-4 py-3">{m.default ? "Yes" : "No"}</td>
                    <td className="px-4 py-3 text-right">
                      {!m.default && <button onClick={() => setDefault(m.id)} className="mr-3 text-sm text-cyan-300 hover:text-cyan-200">Make default</button>}
                      <button onClick={() => remove(m.id)} className="text-sm text-red-300 hover:text-red-200">Remove</button>
                    </td>
                  </tr>
                ))}
                {!methods.length && <tr><td colSpan={5} className="px-4 py-6 text-center text-neutral-400">No payment methods.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </main>
  );
}
