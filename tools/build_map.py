"""Builds web/izmir-map.json: simplified district outlines of İzmir for the website's map.

    python tools/build_map.py

Source: "izmir-sehir-haritasi" dataset (ilceler.geojson, ~10 MB) on İzmir's open data portal.
The file is read into memory only; what is saved is a few dozen KB of SVG path data:
coordinates are projected to a 1000-unit-wide plane and simplified with Douglas-Peucker.
"""
import json
import math
from pathlib import Path

import requests

SOURCE = ("https://acikveri.bizizmir.com/dataset/9292e9ab-3832-45a7-99e6-b1c5c6e35264/resource/"
          "c4b1da96-c547-4cca-a9a7-4053d0fee54f/download/ilceler.geojson")
OUT = Path(__file__).parent.parent / "web" / "izmir-map.json"
WIDTH = 1000
TOLERANCE = 0.9      # map units (of 1000): smaller keeps more detail
MIN_AREA = 6.0       # drop islands smaller than this (square map units)
EXTRA_POINTS = [(28.065418, 38.760674)]   # Gördes Dam lies in Manisa: keep it inside the frame
PAD = 0.04           # degrees of margin around everything


def rings(geometry):
    polys = geometry["coordinates"] if geometry["type"] == "MultiPolygon" else [geometry["coordinates"]]
    for poly in polys:
        for ring in poly:
            yield ring


def simplify(points, tol):
    """Douglas-Peucker: keep only the points that bend the line more than `tol`."""
    if len(points) < 3:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        (ax, ay), (bx, by) = points[a], points[b]
        dx, dy = bx - ax, by - ay
        length = math.hypot(dx, dy)
        best, index = 0.0, None
        for i in range(a + 1, b):
            px, py = points[i]
            if length == 0:      # closed ring: first and last point are the same, use plain distance
                d = math.hypot(px - ax, py - ay)
            else:
                d = abs(dy * px - dx * py + bx * ay - by * ax) / length
            if d > best:
                best, index = d, i
        if index is not None and best > tol:
            keep[index] = True
            stack += [(a, index), (index, b)]
    return [p for p, k in zip(points, keep) if k]


def area(points):
    return abs(sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(points, points[1:] + points[:1]))) / 2


def main() -> None:
    data = requests.get(SOURCE, timeout=120).json()
    features = data["features"]
    lons = [p[0] for f in features for r in rings(f["geometry"]) for p in r] + [p[0] for p in EXTRA_POINTS]
    lats = [p[1] for f in features for r in rings(f["geometry"]) for p in r] + [p[1] for p in EXTRA_POINTS]
    min_lon, max_lon = min(lons) - PAD, max(lons) + PAD
    min_lat, max_lat = min(lats) - PAD, max(lats) + PAD
    kx = math.cos(math.radians((min_lat + max_lat) / 2))      # shrink longitude to keep shapes true
    scale = WIDTH / ((max_lon - min_lon) * kx)
    height = round((max_lat - min_lat) * scale)

    def project(lon, lat):
        return ((lon - min_lon) * kx * scale, (max_lat - lat) * scale)

    districts = []
    for f in features:
        name = next((v for k, v in f["properties"].items() if "AD" in k.upper() and isinstance(v, str)), "")
        parts = []
        for ring in rings(f["geometry"]):
            pts = simplify([project(lon, lat) for lon, lat, *_ in ring], TOLERANCE)
            if len(pts) >= 4 and area(pts) >= MIN_AREA:
                parts.append("M" + "L".join(f"{x:.1f},{y:.1f}" for x, y in pts) + "Z")
        if parts:
            districts.append({"name": name, "d": "".join(parts)})   # kept upper case: str.title() breaks "İ"

    OUT.write_text(json.dumps({
        "source": "İzmir Büyükşehir Belediyesi Açık Veri Portalı, izmir-sehir-haritasi (ilceler.geojson)",
        "width": WIDTH, "height": height,
        "projection": {"min_lon": min_lon, "max_lat": max_lat, "kx": kx, "scale": scale},
        "districts": districts,
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(districts)} ilçe, {OUT.stat().st_size // 1024} KB, {WIDTH}x{height}")


if __name__ == "__main__":
    main()
