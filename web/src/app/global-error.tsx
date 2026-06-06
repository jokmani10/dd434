"use client";

/**
 * Root-level error UI. Defining this avoids Turbopack/RSC dev issues where the
 * built-in global-error client chunk is missing from the manifest.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="min-h-full bg-zinc-50 p-8 text-zinc-900 antialiased">
        <h1 className="text-lg font-semibold">Something went wrong</h1>
        {process.env.NODE_ENV === "development" && error?.message ? (
          <pre className="mt-4 max-w-full overflow-x-auto rounded-lg bg-zinc-100 p-4 text-xs">
            {error.message}
          </pre>
        ) : null}
        <button
          type="button"
          onClick={() => reset()}
          className="mt-6 rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white"
        >
          Try again
        </button>
      </body>
    </html>
  );
}
