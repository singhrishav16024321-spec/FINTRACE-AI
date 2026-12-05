"""Generate the FINTRACE academic demonstration dataset with Python's standard library."""

import csv
import json
import math
import random
from collections import Counter, defaultdict, deque
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CONFIG = json.loads((ROOT / "config.json").read_text(encoding="utf-8"))
REFERENCE = datetime.fromisoformat(CONFIG["monitoringReference"])
START = REFERENCE - timedelta(days=365)
IST = timezone(timedelta(hours=5, minutes=30))
OUTPUT = ROOT / "synthetic" / "transactions.csv"
SEED = 1729
COUNT = 20_000
ACCOUNTS = 500
MAX_AMOUNT = 500_000
CITIES = {
    "Mumbai": (19.076, 72.878), "Delhi": (28.614, 77.209),
    "Bengaluru": (12.972, 77.595), "Pune": (18.520, 73.857),
    "Chennai": (13.083, 80.271), "Hyderabad": (17.385, 78.487),
}
SCENARIOS = ("spending_spike", "velocity_burst", "unfamiliar_device",
             "unusual_location", "suspicious_relationship")
CHANNELS = ("UPI", "Card", "IMPS", "NEFT", "RTGS")
FIELDS = (
    "transaction_id", "account_id", "merchant_id", "device_id", "timestamp",
    "transaction_amount", "historical_average_amount", "transactions_last_hour",
    "new_device", "distance_from_usual_location_km", "transaction_hour",
    "failed_authentication_attempts", "merchant_risk_level",
    "suspicious_entity_connection", "account_age_days", "transaction_channel",
    "city", "previous_transaction_amounts", "is_fraud", "data_source",
    "scenario", "currency", "account_opened_at",
)


def distance(first, second):
    lat1, lon1 = map(math.radians, CITIES[first])
    lat2, lon2 = map(math.radians, CITIES[second])
    value = math.sin((lat2 - lat1) / 2) ** 2
    value += math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return round(12_742 * math.asin(math.sqrt(value)), 2)


def generate():
    rng = random.Random(SEED)
    cities = tuple(CITIES)
    profiles = {
        account: (rng.choice(cities), rng.randint(400, 10_000) * (4 if account % 20 == 0 else 1),
                  START - timedelta(days=rng.randint(1, 2200)))
        for account in range(1, ACCOUNTS + 1)
    }
    events = {}
    recent_episodes = [REFERENCE - timedelta(seconds=3600 + episode * 301) for episode in range(5)]
    recent_episodes += [REFERENCE - timedelta(days=days, hours=2) for days in (2, 5, 9, 18, 25)]
    for episode in range(100):
        account = episode + 1
        end = (
            recent_episodes[episode] if episode < len(recent_episodes)
            else START + timedelta(days=20 + 3 * episode, hours=15)
        )
        scenario = SCENARIOS[episode % len(SCENARIOS)]
        events[end] = (account, scenario)
        for minutes in ((10, 20, 30, 40, 50) if scenario == "velocity_burst" else ()):
            events[end - timedelta(minutes=minutes)] = (account, "normal")
        for days in range(1, 7):
            events[end - timedelta(days=days, seconds=episode)] = (account, "normal")

    while len(events) < COUNT:
        timestamp = START + timedelta(seconds=rng.randint(1, 365 * 86400))
        if timestamp in events or (timestamp.astimezone(IST).hour < 7 and rng.random() < 0.9):
            continue
        account = len(events) % ACCOUNTS + 1
        events[timestamp] = (account, "normal")

    history = defaultdict(lambda: deque(maxlen=6))
    recent = defaultdict(deque)
    known_devices = defaultdict(set)
    city_counts = defaultdict(Counter)
    for index, (timestamp, (account, scenario)) in enumerate(sorted(events.items()), 1):
        home, typical, opened = profiles[account]
        prior = list(history[account])
        average = round(sum(prior) / len(prior), 2) if prior else 0
        city = home if rng.random() < 0.98 else rng.choice(cities)
        usual = city_counts[account].most_common(1)
        if scenario == "unusual_location":
            baseline = usual[0][0] if usual else home
            city = max(cities, key=lambda other: distance(baseline, other))
        device = f"DEV-{account:04d}-" + ("2" if rng.random() < 0.08 else "1")
        if scenario in ("unfamiliar_device", "suspicious_relationship"):
            device = f"DEV-X-{index:05d}" if scenario == "unfamiliar_device" else "DEV-SHARED"
        merchant = 250 if scenario == "suspicious_relationship" else rng.randint(1, 249)
        amount = min(MAX_AMOUNT, max(10, round(typical * rng.lognormvariate(0, 0.65), 2)))
        if scenario == "spending_spike":
            amount = min(MAX_AMOUNT, round(max(average, typical) * 8, 2))
        channel = rng.choices(CHANNELS, [55, 26, 10, 8, 1])[0]
        if amount >= 200_000:
            channel = "RTGS"
        elif channel == "RTGS":
            channel = "NEFT"
        queue = recent[account]
        while queue and queue[0] < timestamp - timedelta(hours=1):
            queue.popleft()
        devices = known_devices[account]
        yield {
            "transaction_id": f"SYN-TX-{index:05d}",
            "account_id": f"ACC-{account:04d}", "merchant_id": f"MER-{merchant:03d}",
            "device_id": device, "timestamp": timestamp.astimezone(timezone.utc).isoformat(),
            "transaction_amount": amount, "historical_average_amount": average,
            "transactions_last_hour": len(queue), "new_device": int(bool(devices) and device not in devices),
            "distance_from_usual_location_km": distance(usual[0][0], city) if usual else 0,
            "transaction_hour": timestamp.astimezone(IST).hour,
            "failed_authentication_attempts": rng.randint(2, 5) if scenario == "unfamiliar_device" else int(rng.random() < 0.025),
            "merchant_risk_level": "high" if merchant >= 240 else "medium" if merchant >= 200 else "low",
            "suspicious_entity_connection": int(merchant == 250),
            "account_age_days": (timestamp - opened).days, "transaction_channel": channel,
            "city": city, "previous_transaction_amounts": json.dumps(prior, separators=(",", ":")),
            "is_fraud": int(scenario != "normal"), "data_source": "synthetic",
            "scenario": scenario, "currency": CONFIG["currency"],
            "account_opened_at": opened.astimezone(timezone.utc).isoformat(),
        }
        history[account].append(amount)
        queue.append(timestamp)
        devices.add(device)
        city_counts[account][city] += 1


if __name__ == "__main__":
    if REFERENCE.utcoffset() is None:
        raise SystemExit("Set monitoringReference to an ISO timestamp with a timezone offset.")
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    temporary = OUTPUT.with_suffix(".tmp")
    with temporary.open("w", newline="", encoding="utf-8") as output:
        writer = csv.DictWriter(output, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(generate())
    temporary.replace(OUTPUT)
    print(f"Generated {COUNT:,} synthetic transactions with seed {SEED}: {OUTPUT}")
