// app/network/map/page.tsx
import Breadcrumbs from "@/app/components/Breadcrumbs";

export default function NetworkMapPage() {
  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ network: "Network", map: "Map" }} />
          <h1 className="mt-4 text-3xl font-semibold tracking-tight md:text-4xl">Network Map</h1>
          <p className="mt-3 max-w-2xl text-neutral-300">
            Regions and indicative capacity (mock). Replace the grid with a real map widget later.
          </p>

          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              { region: "US East", providers: 18, gpus: 26, vram: "512 GB" },
              { region: "US West", providers: 12, gpus: 18, vram: "384 GB" },
              { region: "EU West", providers: 15, gpus: 22, vram: "448 GB" },
            ].map((r) => (
              <div key={r.region} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
                <div className="text-base font-medium text-neutral-200">{r.region}</div>
                <div className="mt-2 grid grid-cols-3 gap-2 text-sm text-neutral-300">
                  <div><div className="text-neutral-500">Providers</div>{r.providers}</div>
                  <div><div className="text-neutral-500">GPUs</div>{r.gpus}</div>
                  <div><div className="text-neutral-500">VRAM</div>{r.vram}</div>
                </div>
                <div className="mt-4 h-24 rounded-xl border border-neutral-800 bg-neutral-950" />
              </div>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
