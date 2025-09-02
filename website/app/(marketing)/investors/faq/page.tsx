// app/investors/faq/page.tsx
import Breadcrumbs from "@/app/components/Breadcrumbs";

const FAQ: Array<{ q: string; a: string }> = [
  {
    q: "Is GPYou an alternative to OpenAI?",
    a: "Yes. Keep your client code and switch the base URL. Our Studio is a zero-setup front-end for creative workloads.",
  },
  {
    q: "How do providers get paid?",
    a: "Providers earn GPY for verifiable work; weekly on-chain Merkle claims pay from the Provider Rewards allocation.",
  },
  {
    q: "Do customers need crypto?",
    a: "No. Customers purchase USD credits; tokens are used on the backend for provider settlement and incentives.",
  },
  {
    q: "Does the company sell tokens to the public?",
    a: "No. Any secondary market activity is third-party led.",
  },
];

export default function InvestorsFAQPage() {
  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ investors: "Investors", faq: "FAQ" }} />
          <h1 className="mt-4 text-3xl font-semibold tracking-tight md:text-4xl">FAQ</h1>

          <div className="mt-6 space-y-4">
            {FAQ.map((item) => (
              <details key={item.q} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
                <summary className="cursor-pointer text-base font-medium text-neutral-200">
                  {item.q}
                </summary>
                <p className="mt-2 text-neutral-300">{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
