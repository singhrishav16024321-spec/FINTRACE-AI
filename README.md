# FINTRACE-AI
this is my minor project that assists the investigators in the banks to check for any fraud transactions and any anomaly detected during the course of transaction thus assisting the banks and the whole transaction environment . It helps in identifying and flagging out fraud transactions while keeping the human investigator in loop.

React and Vite dashboard for financial transaction monitoring and fraud investigation.

## Run locally

```powershell
npm.cmd ci
npm.cmd run dev
```

Open the local URL printed by Vite. Run `npm.cmd run lint` and `npm.cmd run build` to check the source and produce the static build.

## Deploy a public demo on Vercel

Create a MongoDB Atlas database and database user. Configure Atlas network access for your machine during setup and for your Vercel deployment. Include your database name in the Atlas connection URI. Save it in the ignored `backend/.env` as `MONGODB_URI`.

From the repository root, seed that database and create a demo investigator:

```powershell
npm.cmd --prefix backend ci
python datasets/generate.py
npm.cmd --prefix backend run import
npm.cmd --prefix backend run create-user -- demo@fintrace.local "Demo Investigator" investigator
```

Import the GitHub repository as a Vercel project. Select **Vite**, keep **Root Directory** at the repository root, and use **Node.js 24.x**. The checked-in `vercel.json` sets the install and build commands, deploys `dist`, sends `/api/*` to the Express function, and supports investigation links.

Set these in **Vercel → Project Settings → Environment Variables** for Production and any Preview environments you want to use:

| Variable | Value |
| --- | --- |
| `MONGODB_URI` | Your Atlas URI with the database name |
| `FINTRACE_SOURCE` | `synthetic` |
| `SECURE_COOKIES` | `true` |

Deploy and open the `vercel.app` URL. Sign in with the credentials from the ignored file printed by `create-user`. The public demo uses synthetic data and rule-based briefs. For the IEEE-CIS version, confirm the permitted audience before hosting the records, and use a reachable LLM endpoint if you need model-backed summaries.

## Deploy a public demo on Render

Create a MongoDB Atlas database and a database user. Allow the local machine during setup and the Render service's outbound IP ranges for ongoing access. Include the database name, such as `fintrace_ai`, in the Atlas URI. Store it as `MONGODB_URI` in the ignored `backend/.env` for local setup.

From the repository root, seed the public-demo database:

```powershell
npm.cmd --prefix backend ci
python datasets/generate.py
npm.cmd --prefix backend run import
npm.cmd --prefix backend run create-user -- demo@fintrace.local "Demo Investigator" investigator
```

Create a **Web Service** in Render, connect FINTRACE-AI's `main` branch, and leave **Root Directory** blank.

| Render setting | Value |
| --- | --- |
| Build Command | `npm ci --include=dev && npm run build && npm --prefix backend ci --omit=dev` |
| Start Command | `npm --prefix backend start` |
| Health Check Path | `/healthz` |
| Environment | `NODE_VERSION=24`, `HOST=0.0.0.0`, `SERVE_FRONTEND=true`, `SECURE_COOKIES=true`, `FINTRACE_SOURCE=synthetic`, and your Atlas `MONGODB_URI` |

The public demo uses the synthetic dashboard and rule-based briefs. Keep Kaggle's IEEE-CIS files and records out of the public deployment unless you have permission to share them with its intended audience. See [the IEEE-CIS competition rules](https://www.kaggle.com/competitions/ieee-fraud-detection/rules). The IEEE-CIS deployment mode also needs a reachable LLM endpoint for model-backed summaries. A model running on your laptop's loopback address is only reachable from that laptop.

## Phase 1 dataset preparation

From the repository root with Python 3.10 or later:

```powershell
python datasets/generate.py
python tests/validate_dataset.py
# Optional. First download the ULB dataset from its publisher.
python datasets/prepare_public.py datasets/raw/creditcardfraud.zip
```

The Python scripts use the standard library. The frontend and generator share `datasets/config.json` for monitoring dates and periods. To move the snapshot, edit the ISO reference timestamp with an explicit timezone offset, regenerate the CSV, and rebuild or restart the frontend.

| Path | Purpose |
| --- | --- |
| `src/` | Existing React overview, queue and investigation views |
| `backend/`, `ml-service/` | Express/MongoDB import and API, plus a FastAPI environment example |
| `datasets/raw/`, `datasets/processed/` | Local public source and prepared benchmark |
| `datasets/synthetic/` | Local generated investigation dataset |
| `tests/`, `docs/` | Dataset validation and Phase 2 handoff |

See the [dataset schema, audit and results](docs/datasets.md).

## IEEE-CIS dashboard

The default API reads the real, anonymized Vesta training data. From the repository root, start MongoDB, install backend dependencies, and pass your KaggleHub download folder:

```powershell
npm.cmd --prefix backend ci
npm.cmd --prefix backend run import:ieee -- 'C:\Users\singh\.cache\kagglehub\competitions\ieee-fraud-detection'
npm.cmd --prefix backend start
```

Run `npm.cmd run dev` in another terminal. The importer left-joins `train_identity.csv` to `train_transaction.csv` by transaction ID and stores 590,540 real transactions, including 20,663 historical fraud labels, in a dedicated MongoDB collection. Keep Kaggle files and tokens outside Git.

The dashboard uses elapsed source time and the last observed record as its reference. The longest filter covers all available history. Amounts retain the original units. The flagged queue uses historical fraud labels. **All transactions** lets you browse the entire dataset by period and risk band or look up an exact transaction ID.

### IEEE-CIS risk scores

The independent 0–100 peer-anomaly score adds up to 60 points for unusually large amounts, 20 for an uncommon payment-card network, and 20 for an uncommon device type. It uses only transactions with strictly earlier timestamps. Amounts are compared on a logarithmic scale to earlier payments for the same product code or the overall earlier dataset when product history is sparse. Categorical signals use smoothed frequencies among earlier same-product rows with the relevant field. Each signal requires at least 200 comparable observations. Missing or insufficient evidence contributes zero and is marked unavailable alongside the evidence coverage.

Bands are Low (0–29), Medium (30–59), High (60–79) and Critical (80–100). This explainable heuristic is an anomaly indicator without probability calibration. The historical fraud label is retained separately and never used in scoring. Re-run the IEEE-CIS import to add scores to a previously imported snapshot.

**High-risk cases** opens the full history at 60 points and above, highest scores first. Each transaction has a shareable, authenticated investigation URL. Investigators can add cases to the flagged queue as suspected fraud or clear their review flag. Review status is stored independently of the release label and survives reimports.

The 30-day amount chart compares the selected payment with earlier payments sharing all six anonymized card attributes. The payment account profile displays that cohort's reference, card network, card type, and paginated payments for the year ending at the dataset’s latest timestamp. The release covers about six months and provides no verified account ownership or cardholder names. Freeze and unfreeze persist an account-wide simulation status and log the action. Historical transactions remain available to review. Re-run the public import to populate card cohorts for an older snapshot.

### Investigator sign-in and activity

Create an account once per user with MongoDB running:

```powershell
npm.cmd --prefix backend run create-user -- admin@fintrace.local "FINTRACE Administrator" admin
```

Use `investigator` for an investigator account. The command prints the path of a Git-ignored `backend/signin-*.local` file containing the generated sign-in details. Keep that file private. The workspace saves hashed passwords, expiring sessions, and per-user activity in MongoDB. Both roles can use the investigation dashboard. Each user can see their own history, including sign-ins, dashboard navigation, exports, case views, summaries and sign-outs.

Successful sign-in opens **Risk Overview**, the signed-in **Home** page. Open **Settings** to see your investigator profile and account details.

### Local AI summaries

Run an OpenAI-compatible inference server on `127.0.0.1:8087` with model alias `qwen2.5`, or set `LLM_BASE_URL` and `LLM_MODEL` in `backend/.env`. Use an API key only if your chosen server requires one. The local workspace setup uses the official llama.cpp release and Qwen2.5-0.5B-Instruct GGUF. Runtime and model files are excluded from Git.

If the runtime and model have already been downloaded into this checkout, start the model from the repository root:

```powershell
& '.\.llm-runtime\bin\llama-server.exe' --model '.\.llm-runtime\qwen.gguf' --host 127.0.0.1 --port 8087 --alias qwen2.5 --ctx-size 2048 --threads 4 --parallel 1
```

Open a transaction and select **Generate summary**. The model selects from validated IEEE-CIS case facts, which can include the anomaly score. The brief identifies the model or explicitly labels a factual fallback if inference is unavailable.

With MongoDB, the IEEE-CIS API and the local inference server running, run `npm.cmd --prefix backend run test:workspace` to exercise the full flow with a temporary investigator. Set `FINTRACE_TEST_PORT` to the API port if it differs from 3003.

## Phase 2 synthetic prototype

Use Node.js 24 and Python 3.10 or newer. Start a MongoDB server and use a dedicated project database. The default URI is `mongodb://127.0.0.1:27017/fintrace_ai`. For a different URI, copy `backend/.env.example` to `backend/.env` and edit the URI there. Keep credentials out of the frontend and Git.

From the repository root:

```powershell
npm.cmd --prefix backend ci
python datasets/generate.py
npm.cmd --prefix backend run import
npm.cmd --prefix backend start
```

To serve the earlier synthetic prototype instead, set `$env:FINTRACE_SOURCE = 'synthetic'` before starting the backend. The synthetic import validates the complete CSV, calculates prototype risk scores, and builds indexes before replacing its dedicated collection. Repeating that import replaces the snapshot without duplicates.

In another PowerShell window in the repository root, run `npm.cmd run dev` and open the Vite URL. If the API is unavailable, the dashboard offers a retry. For an explicit fixture-only demo session, set `$env:VITE_DATA_MODE = 'demo'` before starting Vite. A static production host must route `/api` to Express. Vite handles that proxy for development and local preview.

| API | Purpose |
| --- | --- |
| `GET /api/health` | Snapshot readiness |
| `GET /api/monitoring?days=7` | Monitored volume, flagged evidence and chart buckets for any supported window |
| `GET /api/transactions/:id` | Investigation record and risk breakdown |

Run `npm.cmd --prefix backend test` for the scoring and API tests. The API flags transactions at 20 points by default and uses a separate 80-point cutoff for Critical. Scores are deterministic prototype rules. Synthetic fraud labels are retained in storage for possible evaluation and excluded from API responses and scoring inputs. The investigation brief still uses a local template. FastAPI and LLM integration are future work.
