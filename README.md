# Sort by BIN (Next.js)

## Vercel

1. Push this repository to GitHub (or GitLab / Bitbucket).
2. In [Vercel](https://vercel.com): **Add New Project** → import the repo.
3. Under **Root Directory**, set **`web`** (not the repo root).
4. Deploy. The app reads BIN data from `web/data/` (commit `ranges.csv`, `bin_overrides.csv`, and optional `bin_overrides_extra.csv` — extra only adds BINs missing from the main overrides file). Optional large BIN CSVs: `npm run download:bins` / `download:bins:extra` in CI or locally (see `web/package.json`).

Optional environment variables (Vercel → Project → Settings → Environment Variables):

- `BINCODES_API_KEY` — online BIN lookup ([Bincodes API](https://www.bincodes.com/api-bin-checker/))
- `BINCODES_FORMAT` — `json` (default) or `xml`
- `RAPIDAPI_KEY` — optional [RapidAPI](https://rapidapi.com/) key (`x-rapidapi-key`). **POST bin-only:** `RAPIDAPI_BIN_HOST` (default `bin-check4.p.rapidapi.com`), body `{ bin }`. **GET:** `RAPIDAPI_BIN_GET_HOST` (e.g. `bin-ip-checker.p.rapidapi.com`). **POST bin+ip** (same style as RapidAPI’s bin-ip checker: query `?bin=&ip=` and JSON body): set `RAPIDAPI_BIN_IP_POST_HOST=bin-ip-checker.p.rapidapi.com` and optionally `BIN_IP_CHECKER_IP` (fixed IP for every lookup — use only if your subscription expects it). Order when all are on: Bincodes → POST bin-only → GET → POST bin+ip. Set `RAPIDAPI_BIN_POST=0` to skip the first POST host.
- `BIN_REMOTE_MAX_PER_REQUEST`, `BIN_REMOTE_DELAY_MS` — cap and pace **each** client (Bincodes + each RapidAPI variant above gets its own counter). Defaults: **120** per client per sort on Vercel, **400** when not on Vercel; delay **120 ms**. Unknown BINs are queried in **line-count order**. Each **unique** 6-digit BIN is queried at most once per client per upload.
- **Telegram (env-only, server):** With `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` (or aliases `TELEGRAM_TOKEN` / `TELEGRAM_CHAT`), every successful `/api/sort` **automatically** sends the zip via `sendDocument` (no UI toggle). Set `TELEGRAM_AUTO_SEND_ZIP=0` to disable only the auto-send while keeping credentials for webhooks. **Webhook:** `GET /api/telegram` → `webhookUrl`; `POST /api/telegram/webhook`. Optional `TELEGRAM_WEBHOOK_SECRET`; `TELEGRAM_WEBHOOK_ENABLED=0` disables the webhook route. `/start` replies with your chat id.

**Limits:** Vercel request bodies are capped (~4 MB on Hobby); uploads above that will be rejected unless you raise limits on a Pro plan or split files.
