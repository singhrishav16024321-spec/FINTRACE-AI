"""Validate generated CSV records by independently replaying their account histories."""

import csv
import json
import re
import sys
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "datasets"))
from generate import ACCOUNTS, CHANNELS, CITIES, CONFIG, COUNT, FIELDS, IST, MAX_AMOUNT, OUTPUT, REFERENCE, SCENARIOS, START, distance


def require(condition, message):
    if not condition:
        raise ValueError(message)


def validate(path):
    ids, accounts, merchants, devices = set(), set(), set(), set()
    history = defaultdict(list)
    opened_accounts = {}
    labels, scenarios = Counter(), Counter()
    window_counts = {label: [0, 0] for label, _ in CONFIG["windows"]}
    previous = START
    bounds = [float("inf"), 0]
    with path.open(encoding="utf-8", newline="") as source:
        reader = csv.DictReader(source)
        require(reader.fieldnames == list(FIELDS), "Unexpected CSV schema")
        for row in reader:
            key = row.get("transaction_id")
            require(None not in row and all(row.values()), f"{key}: missing or extra data")
            account, merchant, device = (row[field] for field in ("account_id", "merchant_id", "device_id"))
            timestamp, opened = (datetime.fromisoformat(row[field]) for field in ("timestamp", "account_opened_at"))
            amount = float(row["transaction_amount"])
            require(re.fullmatch(r"SYN-TX-\d{5}", key) and key not in ids, f"{key}: invalid or duplicate transaction ID")
            require(re.fullmatch(r"ACC-\d{4}", account) and 1 <= int(account[4:]) <= ACCOUNTS, f"{key}: invalid account")
            require(re.fullmatch(r"MER-\d{3}", merchant) and 1 <= int(merchant[4:]) <= 250, f"{key}: invalid merchant")
            require(device in {f"DEV-{account[4:]}-1", f"DEV-{account[4:]}-2", "DEV-SHARED", f"DEV-X-{key[-5:]}"}, f"{key}: invalid device")
            require(timestamp.utcoffset() == timedelta(0) and previous < timestamp <= REFERENCE, f"{key}: invalid timestamp or order")
            require(10 <= amount <= MAX_AMOUNT, f"{key}: invalid amount")
            require(row["currency"] == CONFIG["currency"] and row["data_source"] == "synthetic", f"{key}: invalid provenance")
            require(row["transaction_channel"] in CHANNELS and row["city"] in CITIES, f"{key}: invalid channel or city")
            require(0 <= int(row["failed_authentication_attempts"]) <= 5, f"{key}: invalid authentication attempts")

            prior = history[account]
            prior_amounts = [event[1] for event in prior[-6:]]
            prior_devices = {event[2] for event in prior}
            usual = Counter(event[3] for event in prior).most_common(1)
            expected_distance = distance(usual[0][0], row["city"]) if usual else 0
            average = round(sum(prior_amounts) / len(prior_amounts), 2) if prior_amounts else 0
            velocity = sum(event[0] >= timestamp - timedelta(hours=1) for event in prior)
            is_new = int(bool(prior_devices) and device not in prior_devices)
            require(json.loads(row["previous_transaction_amounts"]) == prior_amounts, f"{key}: history leakage or mismatch")
            require(float(row["historical_average_amount"]) == average, f"{key}: average leakage or mismatch")
            require(int(row["transactions_last_hour"]) == velocity, f"{key}: velocity leakage or mismatch")
            require(int(row["new_device"]) == is_new, f"{key}: device leakage or mismatch")
            require(float(row["distance_from_usual_location_km"]) == expected_distance, f"{key}: geographic leakage or mismatch")
            require(opened <= START and opened_accounts.setdefault(account, opened) == opened
                    and int(row["account_age_days"]) == (timestamp - opened).days, f"{key}: inconsistent account age")
            require(int(row["transaction_hour"]) == timestamp.astimezone(IST).hour, f"{key}: inconsistent transaction hour")
            merchant_number = int(merchant[4:])
            risk = "high" if merchant_number >= 240 else "medium" if merchant_number >= 200 else "low"
            require(row["merchant_risk_level"] == risk
                    and int(row["suspicious_entity_connection"]) == (merchant == "MER-250"), f"{key}: inconsistent entity context")
            scenario = row["scenario"]
            label = int(row["is_fraud"])
            require(scenario in ("normal", *SCENARIOS) and label == (scenario != "normal"), f"{key}: inconsistent synthetic label")
            evidence = {
                "normal": True, "spending_spike": average > 0 and amount >= average * 4,
                "velocity_burst": velocity >= 5, "unfamiliar_device": is_new == 1,
                "unusual_location": expected_distance > 500,
                "suspicious_relationship": merchant == "MER-250" and device == "DEV-SHARED",
            }
            require(evidence[scenario], f"{key}: assigned scenario lacks evidence")

            for name, days in CONFIG["windows"]:
                if timestamp > REFERENCE - timedelta(days=days):
                    window_counts[name][0] += 1
                    window_counts[name][1] += label
            prior.append((timestamp, amount, device, row["city"]))
            previous = timestamp
            ids.add(key)
            accounts.add(account)
            merchants.add(merchant)
            devices.add(device)
            bounds = [min(bounds[0], amount), max(bounds[1], amount)]
            labels[label] += 1
            scenarios[scenario] += 1

    require(len(ids) == COUNT and len(accounts) == ACCOUNTS, "Unexpected record or account count")
    require(labels[0] > 0 and 0 < labels[1] / COUNT < 0.05, "Unexpected class distribution")
    require(all(scenarios[name] for name in SCENARIOS), "Missing suspicious scenarios")
    require(all(total > fraud > 0 for total, fraud in window_counts.values()), "Incomplete monitoring-window coverage")
    require(sum(CONFIG["riskWeights"].values()) == 100 and len(CONFIG["riskWeights"]) == 9, "Invalid total risk weights")
    require([score for band in CONFIG["riskBands"] for score in range(band["min"], band["max"] + 1)]
            == list(range(101)), "Risk bands must cover 0–100, once each")
    print(json.dumps({"transactions": len(ids), "accounts": len(accounts), "merchants": len(merchants),
                      "devices": len(devices), "amount_bounds_INR": bounds, "labels": labels,
                      "scenarios": scenarios, "windows_total_and_fraud": window_counts}, indent=2))
    print("PASS: schema, integrity, scenario evidence, coverage, and prior-only history replay.")


if __name__ == "__main__":
    validate(Path(sys.argv[1]) if len(sys.argv) > 1 else OUTPUT)
