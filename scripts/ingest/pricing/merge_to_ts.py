#!/usr/bin/env python3
"""
merge_to_ts.py — Phase 3, step 4.

Converts a reviewed batch `extractions.json` (list of ClinicPrice rows, as
emitted by classify_confidence / run_batch) into a generated TypeScript store
at src/data/pricing/{service}-pricing.ts.

Deterministic: rows are sorted by (clinicId, serviceKey, low) and internal
fields (leading-underscore, e.g. `_penalties`) are stripped, so re-running on
the same batch yields a byte-identical file — clean reviewable diffs. The file
carries a header comment (batch id, asOf, row count) and is marked
"generated — do not hand-edit".

Before writing, every row passes through normalize(): a recurring plan filed as
the price of one scan becomes a membership, and a members-only rate becomes
priceType "member". See the comment above normalize().

Usage:
  python3 scripts/ingest/pricing/merge_to_ts.py <extractions.json> \
      [--out src/data/pricing/dexa-pricing.ts] \
      [--export-name DEXA_PRICING] \
      [--batch-id pricing-batch-dexa-national]
"""
import argparse
import json
import os
import re
import sys
from datetime import datetime, timezone

# Field order in the emitted object literal. Optional fields are skipped when
# absent so the diff stays minimal. `clinicId`/`serviceKey`/`display` first.
FIELD_ORDER = [
    "clinicId",
    "serviceKey",
    "serviceLabel",
    "display",
    "low",
    "high",
    "unit",
    "currency",
    "priceType",
    "medsIncluded",
    "source",
    "confidence",
    "asOf",
]

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))


def fmt_num(x):
    """75.0 -> '75', 39.95 -> '39.95', 182.5 -> '182.5'. Never scientific."""
    n = float(x)
    if n.is_integer():
        return str(int(n))
    return ("%g" % n)


def js_str(s):
    """A safe TS/JS double-quoted string literal (handles newlines, quotes)."""
    return json.dumps(s, ensure_ascii=False)


def render_citation(cit):
    url = js_str(cit.get("url", ""))
    quote = js_str(cit.get("quote", ""))
    return "{ url: %s, quote: %s }" % (url, quote)


def render_row(row):
    lines = ["  {"]
    for key in FIELD_ORDER:
        if key not in row or row[key] is None:
            continue
        val = row[key]
        if key in ("low", "high", "confidence"):
            lines.append(f"    {key}: {fmt_num(val)},")
        elif key == "medsIncluded":
            lines.append(f"    {key}: {'true' if val else 'false'},")
        else:  # all remaining fields are strings
            lines.append(f"    {key}: {js_str(val)},")
    # A chain's city-specific price: the "state/city" places the row applies to.
    if row.get("places"):
        lines.append(f"    places: {json.dumps(row['places'])},")
    # citation is a required nested object, emitted after the scalar fields
    if row.get("citation"):
        lines.append(f"    citation: {render_citation(row['citation'])},")
    lines.append("  },")
    return "\n".join(lines)


# --- What counts as the price of one visit ----------------------------------
# The site's headline price is what anyone pays for one visit. Two kinds of
# extracted row are something else. They are refiled here, at the last step
# before the store is written, so regenerating from a reviewed batch always
# applies the rule:
#   1. A recurring plan filed as a scan ("1 scan / month, paid monthly $39.95")
#      is a membership. Filed as a dexa-scan price it became the clinic's
#      headline, below what one scan bought on its own costs.
#   2. A rate that only paying members get ("Botox, member price, $9/unit") is
#      priceType "member": shown with that label, never as the headline and
#      never in a typical-price figure.
RECURRING_UNITS = ("month", "quarter", "year")
PERIOD_WORDING = (
    ("month", re.compile(r"/\s*mo(nth)?\b|paid monthly|per month", re.I)),
    ("quarter", re.compile(r"/\s*(qtr|quarter)\b|paid quarterly|per quarter", re.I)),
    ("year", re.compile(r"/\s*(yr|year)\b|paid (annually|yearly)|per year", re.I)),
)
# "member price", "VIP membership price", "member rate", "member add-on" and the
# like in the service label. Not "Non Member ...", which is the regular price.
MEMBER_RATE = re.compile(
    r"(?<!non )(?<!non-)\bmember(ship)?\b[^)]*\b(price|pricing|rate|preferred|add-on|perk|per unit)\b",
    re.I,
)


def normalize(row):
    key, kind, unit = row.get("serviceKey"), row.get("priceType"), row.get("unit")
    if key == "dexa-scan" and kind == "standard":
        text = "%s %s" % (row.get("display", ""), (row.get("citation") or {}).get("quote", ""))
        period = unit if unit in RECURRING_UNITS else next(
            (name for name, wording in PERIOD_WORDING if wording.search(text)), None)
        if period:
            return {**row, "serviceKey": "membership", "unit": period}
    if (kind in ("standard", "per-unit") and key != "membership" and unit not in RECURRING_UNITS
            and MEMBER_RATE.search(row.get("serviceLabel") or "")):
        return {**row, "priceType": "member"}
    return row


def sort_key(row):
    low = row.get("low")
    low_num = float(low) if isinstance(low, (int, float)) else float("inf")
    return (row.get("clinicId", ""), row.get("serviceKey", ""), low_num)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("extractions", help="path to a batch extractions.json")
    ap.add_argument("--out", default="src/data/pricing/dexa-pricing.ts",
                    help="output .ts path (relative to repo root or absolute)")
    ap.add_argument("--export-name", default="DEXA_PRICING")
    ap.add_argument("--batch-id", default=None,
                    help="defaults to the extractions.json parent directory name")
    args = ap.parse_args()

    with open(args.extractions, "r", encoding="utf-8") as f:
        rows = json.load(f)
    if not isinstance(rows, list):
        sys.exit("expected a JSON list of ClinicPrice rows")

    batch_id = args.batch_id or os.path.basename(os.path.dirname(os.path.abspath(args.extractions)))
    as_of = max((r.get("asOf", "") for r in rows), default="") or datetime.now(timezone.utc).date().isoformat()  # a UTC day, as the freshness tools date rows

    rows_sorted = sorted((normalize(r) for r in rows), key=sort_key)

    out_path = args.out if os.path.isabs(args.out) else os.path.join(REPO_ROOT, args.out)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)

    header = (
        "// GENERATED — DO NOT HAND-EDIT.\n"
        "// Regenerate with scripts/ingest/pricing/merge_to_ts.py from a reviewed batch.\n"
        f"// Batch: {batch_id}\n"
        f"// As of: {as_of}\n"
        f"// Rows: {len(rows_sorted)}\n"
        "//\n"
        "// Verified per-clinic prices keyed by stable entity id (never slug).\n"
        "// Schema: wiki/centurion/gtm/vitalityscout-pricing-pipeline.md §2.\n\n"
        "import { ClinicPrice } from '@/lib/pricing-types';\n\n"
        f"export const {args.export_name}: ClinicPrice[] = [\n"
    )
    body = "\n".join(render_row(r) for r in rows_sorted)
    content = header + body + "\n];\n"

    with open(out_path, "w", encoding="utf-8") as f:
        f.write(content)

    rel = os.path.relpath(out_path, REPO_ROOT)
    print(f"wrote {len(rows_sorted)} rows -> {rel}  (batch={batch_id}, asOf={as_of})")


if __name__ == "__main__":
    main()
