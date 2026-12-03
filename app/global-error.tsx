"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="bg-zinc-950 text-zinc-100 font-sans antialiased">
        <main className="min-h-screen w-full flex items-center justify-center px-4 py-10">
          <div className="text-center">
            <div className="text-7xl font-semibold tracking-tight text-white">⚠️</div>
            <h1 className="mt-4 text-2xl font-semibold tracking-tight text-white">
              Something went wrong
            </h1>
            <p className="mt-2 text-sm text-zinc-400">
              {error?.message || "An unexpected error occurred."}
            </p>
            <button
              type="button"
              onClick={reset}
              className="mt-6 inline-flex items-center rounded-lg bg-indigo-500 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-400 transition-colors"
            >
              Try again
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
