"""Collector command.

    python -m nabiz.collect                                  # today
    python -m nabiz.collect --date 2026-12-01                # one day
    python -m nabiz.collect --from 2025-01-01 --to 2025-12-31   # backfill a range
    python -m nabiz.collect --only dams,air                  # some sources only
"""
import argparse
import sys
import time
from datetime import date, timedelta

import psycopg
import requests

from nabiz import sources, store
from nabiz.db import get_connection

ALL_SOURCES = ("dams", "air", "produce", "fish")
PAUSE_SECONDS = 0.2   # be polite to the municipality's servers during a backfill


def collect_source(conn, source: str, day: date) -> tuple[str, int]:
    """Fetch, parse and save one source for one day. Returns (status, rows_saved)."""
    if source == "dams":
        rows = sources.parse_dams(sources.fetch_dams(day))
        save = lambda: store.save_dams(conn, rows)
    elif source == "air":
        rows = sources.parse_air(sources.fetch_air(day))
        save = lambda: store.save_air(conn, rows)
    else:
        rows, _skipped = sources.parse_market(sources.fetch_market(source, day))
        save = lambda: store.save_market(conn, source, rows)

    if not rows:
        return "empty", 0
    with conn.transaction():   # all rows of this source-day are saved, or none
        saved = save()
    return "ok", saved


def collect_day(conn, day: date, only: tuple[str, ...]) -> bool:
    """Collect every selected source for one day. Returns False if any source failed."""
    results, all_ok = [], True
    for source in only:
        try:
            status, saved = collect_source(conn, source, day)
            store.log_run(conn, source, day, saved, status)
            results.append(f"{source} {saved}" if status == "ok" else f"{source} -")
        except (requests.RequestException, psycopg.DatabaseError, ValueError, KeyError) as exc:
            # A bad day is logged and skipped; it must not stop a long backfill.
            store.log_run(conn, source, day, 0, "error", f"{type(exc).__name__}: {exc}"[:500])
            results.append(f"{source} HATA")
            all_ok = False
        time.sleep(PAUSE_SECONDS)
    print(f"{day}  " + "  ".join(results), flush=True)
    return all_ok


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description="Collect İzmir open data into PostgreSQL.")
    parser.add_argument("--date", type=date.fromisoformat, help="one day (default: today)")
    parser.add_argument("--from", dest="start", type=date.fromisoformat, help="first day of a range")
    parser.add_argument("--to", dest="end", type=date.fromisoformat, help="last day of a range (default: today)")
    parser.add_argument("--only", default=",".join(ALL_SOURCES),
                        help=f"comma separated sources: {', '.join(ALL_SOURCES)}")
    args = parser.parse_args(argv)
    only = tuple(s.strip() for s in args.only.split(",") if s.strip())
    unknown = set(only) - set(ALL_SOURCES)
    if unknown:
        parser.error(f"unknown source(s): {', '.join(sorted(unknown))}")
    if args.start:
        first, last = args.start, args.end or date.today()
    else:
        first = last = args.date or date.today()
    if first > last:
        parser.error("--from must be before --to")
    return first, last, only


def main(argv=None) -> int:
    first, last, only = parse_args(argv)
    failed_days = 0
    with get_connection() as conn:
        day = first
        while day <= last:
            if not collect_day(conn, day, only):
                failed_days += 1
            day += timedelta(days=1)
    if failed_days:
        print(f"{failed_days} günde en az bir kaynak hata verdi (ayrıntı: collection_runs tablosu).")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
