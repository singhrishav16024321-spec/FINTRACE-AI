"""Ingest the publisher's ULB creditcard CSV or ZIP without fabricating behavioral fields."""

import argparse
import csv
import io
import math
from collections import Counter
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent
COLUMNS = ["Time", *(f"V{i}" for i in range(1, 29)), "Amount", "Class"]


def prepare(source, output):
    reader = csv.DictReader(source)
    if reader.fieldnames != COLUMNS:
        raise ValueError("Expected the original ULB Time, V1–V28, Amount, Class columns in order.")
    writer = csv.writer(output)
    writer.writerow(["elapsed_seconds", *(f"v{i}" for i in range(1, 29)), "source_amount", "is_fraud", "data_source"])
    labels = Counter()
    previous_time = -1
    for line, row in enumerate(reader, 2):
        label = row["Class"]
        values = [row[field] for field in COLUMNS[:-1]]
        try:
            numeric = list(map(float, values))
        except (TypeError, ValueError) as error:
            raise ValueError(f"Invalid numeric field on line {line}.") from error
        if (None in row or label not in ("0", "1") or not all(map(math.isfinite, numeric))
                or numeric[0] < 0 or numeric[0] < previous_time or numeric[-1] < 0):
            raise ValueError(f"Invalid ULB record or time order on line {line}.")
        previous_time = numeric[0]
        writer.writerow([*values, label, "public_ulb"])
        labels[label] += 1
    if not labels["0"] or not labels["1"]:
        raise ValueError("The input must contain both ULB classes.")
    return labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Path to the original creditcard.csv or publisher ZIP")
    args = parser.parse_args()
    output = ROOT / "processed" / "ulb_creditcard.csv"
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary = output.with_suffix(".tmp")
    try:
        with temporary.open("w", newline="", encoding="utf-8") as target:
            if args.source.suffix.lower() == ".zip":
                with ZipFile(args.source) as archive, archive.open("creditcard.csv") as entry:
                    with io.TextIOWrapper(entry, encoding="utf-8-sig", newline="") as source:
                        labels = prepare(source, target)
            else:
                with args.source.open(encoding="utf-8-sig", newline="") as source:
                    labels = prepare(source, target)
        temporary.replace(output)
    except (OSError, ValueError, KeyError, UnicodeError) as error:
        parser.exit(1, f"ULB ingestion failed: {error}\n")
    finally:
        temporary.unlink(missing_ok=True)
    print(f"Prepared {labels.total():,} public ULB rows: {labels['0']:,} genuine, {labels['1']:,} fraud.")


if __name__ == "__main__":
    main()
