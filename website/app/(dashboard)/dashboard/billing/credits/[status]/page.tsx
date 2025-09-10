export default function CheckoutStatusPage({ params }: { params: { status: string } }) {
  const success = params.status === "success";
  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">
            {success ? "Payment successful" : "Payment canceled"}
          </h1>
          <p className="mt-2 text-sm text-neutral-400">
            {success
              ? "Your credit purchase was successful. Credits will appear shortly."
              : "Checkout was canceled or failed. No charges were made."}
          </p>
        </div>
      </section>
    </main>
  );
}
