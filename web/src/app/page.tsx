"use client";

import { useCallback, useState } from "react";

type SortStats = Record<string, number>;

function partitionSortStats(stats: SortStats) {
  let unmatchedLines = 0;
  let noCardLines = 0;
  const countries: { folder: string; lines: number }[] = [];
  for (const [folder, lines] of Object.entries(stats)) {
    if (folder === "_NoCardNumber") {
      noCardLines += lines;
    } else if (folder === "No_BIN_match" || folder.startsWith("No_BIN_match__")) {
      unmatchedLines += lines;
    } else {
      countries.push({ folder, lines });
    }
  }
  countries.sort(
    (a, b) => b.lines - a.lines || a.folder.localeCompare(b.folder),
  );
  const totalLines = Object.values(stats).reduce((s, n) => s + n, 0);
  return { countries, unmatchedLines, noCardLines, totalLines };
}

function SortBreakdown({ stats }: { stats: SortStats }) {
  const { countries, unmatchedLines, noCardLines, totalLines } =
    partitionSortStats(stats);

  return (
    <section
      className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
      aria-label="Sort breakdown by output file group"
    >
      <div className="flex items-baseline justify-between gap-3 border-b border-zinc-100 px-4 py-3 dark:border-zinc-800">
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          Breakdown
        </h2>
        <p className="text-xs font-medium tabular-nums text-zinc-500 dark:text-zinc-400">
          {totalLines.toLocaleString()} lines
        </p>
      </div>

      <div className="max-h-64 overflow-y-auto [scrollbar-width:thin]">
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 z-10 bg-white/95 backdrop-blur-sm dark:bg-zinc-900/95">
            <tr className="border-b border-zinc-100 text-left text-xs font-medium uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:text-zinc-500">
              <th className="px-4 py-2 font-medium">Country / group</th>
              <th className="px-4 py-2 text-right font-medium">Lines</th>
            </tr>
          </thead>
          <tbody className="text-zinc-800 dark:text-zinc-200">
            {countries.map(({ folder, lines }) => (
              <tr
                key={folder}
                className="border-b border-zinc-50 last:border-0 dark:border-zinc-800/80"
              >
                <td className="px-4 py-2.5 pr-2 align-top">
                  <span className="break-words">{folder.replace(/_/g, " ")}</span>
                </td>
                <td className="w-20 shrink-0 px-4 py-2.5 text-right tabular-nums text-zinc-600 dark:text-zinc-300">
                  {lines.toLocaleString()}
                </td>
              </tr>
            ))}
            {unmatchedLines > 0 ? (
              <tr className="border-b border-amber-100 bg-amber-50/60 dark:border-amber-900/40 dark:bg-amber-950/25">
                <td className="px-4 py-2.5 pr-2 align-top">
                  <span className="font-medium text-amber-950 dark:text-amber-100">
                    No BIN match
                  </span>
                  <span className="mt-0.5 block text-xs font-normal text-amber-800/80 dark:text-amber-200/70">
                    Files named No_BIN_match_…your upload name
                  </span>
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums font-medium text-amber-950 dark:text-amber-100">
                  {unmatchedLines.toLocaleString()}
                </td>
              </tr>
            ) : null}
            {noCardLines > 0 ? (
              <tr className="border-b border-zinc-100 bg-zinc-50/80 dark:border-zinc-800 dark:bg-zinc-950/50">
                <td className="px-4 py-2.5 pr-2 align-top">
                  <span className="font-medium text-zinc-700 dark:text-zinc-300">
                    No card number
                  </span>
                  <span className="mt-0.5 block text-xs text-zinc-500 dark:text-zinc-500">
                    Files named No_card_number_on_line_…your upload name
                  </span>
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums text-zinc-600 dark:text-zinc-300">
                  {noCardLines.toLocaleString()}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function Home() {
  // Client-side upload cap (can be set at build time with NEXT_PUBLIC_UPLOAD_MAX_BYTES)
  const CLIENT_MAX_BYTES =
    parseInt(process.env.NEXT_PUBLIC_UPLOAD_MAX_BYTES || "", 10) || 100 * 1024 * 1024;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [stats, setStats] = useState<SortStats | null>(null);
  const [lastFile, setLastFile] = useState<string | null>(null);

  const onSubmit = useCallback(async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setMessage(null);
    setStats(null);
    setLastFile(null);
    const form = e.currentTarget;
    const input = form.elements.namedItem("files") as HTMLInputElement;
    const list = input?.files;
    if (!list?.length) {
      setMessage("Choose a file to upload.");
      return;
    }

    // Only allow a single file upload and enforce client-side size limit
    const file = list[0];
    if (file.size > CLIENT_MAX_BYTES) {
      setMessage(
        `File too large — max ${CLIENT_MAX_BYTES / (1024 * 1024)} MB.`,
      );
      return;
    }

    const fd = new FormData();
    fd.append("files", file);

    setBusy(true);
    try {
      const res = await fetch("/api/sort", {
        method: "POST",
        body: fd,
      });
      const statsHeader = res.headers.get("X-Sort-Stats");
      if (!res.ok) {
        let detail = res.statusText;
        try {
          const j = (await res.json()) as { error?: string };
          if (j.error) detail = j.error;
        } catch {
          /* ignore */
        }
        setMessage(detail);
        return;
      }
      if (statsHeader) {
        try {
          setStats(JSON.parse(decodeURIComponent(statsHeader)) as SortStats);
        } catch {
          setStats(null);
        }
      }
      const blob = await res.blob();
      const cd = res.headers.get("Content-Disposition");
      let filename = "cards_sorted.zip";
      const m = cd?.match(/filename="([^"]+)"/);
      if (m?.[1]) filename = m[1];

      const tgSent = res.headers.get("X-Telegram-Sent");
      const tgErrRaw = res.headers.get("X-Telegram-Error");
      let telegramProblem: string | null = null;
      if (tgSent && tgSent !== "yes" && tgErrRaw) {
        try {
          telegramProblem = `Telegram: ${decodeURIComponent(tgErrRaw)}`;
        } catch {
          telegramProblem = "Telegram: could not send zip.";
        }
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      setLastFile(filename);
      setMessage(telegramProblem);
    } catch {
      setMessage("Network error. Try again.");
    } finally {
      setBusy(false);
    }
  }, []);

  return (
    <div className="min-h-full bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <main className="mx-auto flex max-w-lg flex-col gap-8 px-4 py-16 sm:py-24">
        <h1 className="text-2xl font-semibold tracking-tight">
          Sort by countries (BIN)
        </h1>

        <form
          onSubmit={onSubmit}
          className="flex flex-col gap-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
        >
          <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
            Files (.txt, .csv, .lst, .log)
            <input
              name="files"
              type="file"
              multiple
              accept=".txt,.csv,.lst,.log,text/plain,text/csv"
              disabled={busy}
              className="mt-2 block w-full cursor-pointer text-sm file:mr-4 file:rounded-lg file:border-0 file:bg-zinc-900 file:px-4 file:py-2 file:text-white hover:file:bg-zinc-800 dark:file:bg-zinc-100 dark:file:text-zinc-900"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-emerald-700 disabled:opacity-50"
          >
            {busy ? "Sorting by country…" : "Sort by country and download zip"}
          </button>
        </form>

        {message ? (
          <p
            className={`text-sm ${message.startsWith("Choose ") ? "text-amber-700 dark:text-amber-400" : "text-red-600 dark:text-red-400"}`}
            role="status"
          >
            {message}
          </p>
        ) : null}

        {lastFile ? (
          <p className="text-xs text-zinc-500 dark:text-zinc-500">
            Last download: {lastFile}
          </p>
        ) : null}

        {stats && Object.keys(stats).length > 0 ? (
          <SortBreakdown stats={stats} />
        ) : null}
      </main>
    </div>
  );
}
