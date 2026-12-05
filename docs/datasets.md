# Phase 1 datasets

## Frontend audit

`src/main.jsx` mounts React. `src/App.jsx` switches between overview, flagged queue and investigation using component state, so the views have no independent URLs. The queue supports time filtering, search, risk filtering, pagination and CSV export. Recharts renders flagged activity and transfer history. Lucide provides the icons and `src/index.css` provides styling. Axios and React Router are declared dependencies.

`src/monitoring.js` expands six hardcoded cases across a year and supplies synthetic monitored volumes, risk scores, alert reasons, transfer histories and hourly counts. The UI aggregates those fixtures and renders a local summary template. The frontend retains the legacy demo scores and labels. The new configuration defines the Phase 2 risk policy.

## Synthetic investigation dataset

Run `python datasets/generate.py` to create `datasets/synthetic/transactions.csv`. Seed 1729 and the shared monitoring reference default to a reproducible 365-day snapshot ending 2 December 2026 at noon IST. Windows exclude the start and include the reference, using 1, 7, 14, 30, 90 and 365 elapsed days.

| Fields | Meaning |
| --- | --- |
| `transaction_id`, `account_id`, `merchant_id`, `device_id` | Synthetic identifiers within a snapshot |
| `timestamp`, `transaction_hour` | UTC ISO timestamp and local hour in IST |
| `transaction_amount`, `currency` | Positive INR amount |
| `previous_transaction_amounts`, `historical_average_amount` | JSON array of up to six strictly earlier same-account amounts, oldest first, and their mean. Empty history uses an empty array and zero mean. |
| `transactions_last_hour` | Earlier same-account transfers since one hour before the transaction |
| `new_device` | 1 when prior account history exists and the device has never appeared in it |
| `city`, `distance_from_usual_location_km` | Observed city and distance from the most frequent prior city. Ties favor the first seen city. Empty history uses zero distance. |
| `failed_authentication_attempts` | Simulated failed attempts known at transaction time |
| `merchant_risk_level`, `suspicious_entity_connection` | Simulated merchant catalog risk and known relationship available at transaction time. The predesignated merchant MER-250 and a shared device support cross-account examples. |
| `account_opened_at`, `account_age_days` | Synthetic onboarding timestamp and elapsed whole days |
| `transaction_channel` | UPI, Card, IMPS, NEFT or RTGS |
| `is_fraud`, `data_source`, `scenario` | Controlled label, synthetic provenance and named scenario. Exclude label and scenario from model predictors. |

The nine prototype risk maxima are 20 for amount deviation, 15 for velocity, 10 each for new device, geography, unusual time, failed authentication, merchant risk and suspicious relationships, and 5 for account age. Bands are Low (0–29), Medium (30–59), High (60–79) and Critical (80–100). The prototype weights are illustrative. A future unusual-time calculation can compare the local hour with earlier account activity. No model training, probabilities or evaluation were performed.

## Public benchmark

The [ULB/Worldline Credit Card Fraud Detection release](https://www.kaggle.com/datasets/mlg-ulb/creditcardfraud) covers two days of European card transactions from September 2013. It contains `Time` (elapsed seconds), PCA components `V1`–`V28`, `Amount`, and binary `Class`. It lacks account, merchant and device IDs, absolute timestamps, locations, authentication attempts and account histories. The source amount is preserved as `source_amount` without an INR conversion.

The publisher ZIP downloaded without authentication during Phase 1. If access changes, sign in to Kaggle and use the dataset download button. Place the original ZIP or CSV in `datasets/raw/` and run `python datasets/prepare_public.py datasets/raw/creditcardfraud.zip` or pass the CSV path. Output goes to `datasets/processed/ulb_creditcard.csv` after checks for source columns, finite numbers, chronological order and valid labels. The public and synthetic records remain separate.

## Verified default snapshot

Synthetic output has 20,000 transactions, 500 accounts, 250 merchants, 1,008 devices, and amounts from ₹41.54 to ₹2,09,624.82. There are 19,900 normal records and 100 synthetic positives, with 20 examples of each of the five suspicious scenarios.

| Period | Total | Synthetic positives |
| --- | ---: | ---: |
| 24 hours | 64 | 5 |
| 7 days | 458 | 7 |
| 14 days | 859 | 8 |
| 30 days | 1,726 | 10 |
| 90 days | 4,905 | 25 |
| 365 days | 20,000 | 100 |

The synthetic validator checks completeness, IDs, amount and timestamp ranges, label and scenario integrity, window coverage, and chronological replay of history, amount averages, velocity, device familiarity, usual location and account age. The public ingestion processed 284,807 rows, including 284,315 genuine and 492 labeled fraud.

## Phase 2 integration

The [root README](../README.md#phase-2-mongodb-and-dashboard) explains how to import the synthetic CSV and run Express and Vite. The dashboard has separate MongoDB and demo modes, with their respective historical risk policies. Phase 2 applies a fixed overnight-hours rule to the local hour. A personalized time profile, FastAPI model, and LLM brief remain future work.
