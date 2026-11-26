"""
Filter Pune Division's 5 districts (Pune, Satara, Sangli, Solapur, Kolhapur)
from gzipped GeoJSON files under ./selected (or --input) and write to:
  public/geo/pune-division-districts.geojson
"""

import argparse
import gzip
import json
from pathlib import Path

DISTRICTS = {"pune", "satara", "sangli", "solapur", "kolhapur"}


def main():
    parser = argparse.ArgumentParser(description="Extract 5 Pune Division district polygons into public/geo/")
    parser.add_argument(
        "--input",
        default="boundary-data/selected" if Path("boundary-data/selected").exists() else "selected",
        help="Directory containing .gz GeoJSON files (default: boundary-data/selected or selected)",
    )
    parser.add_argument(
        "--output",
        default="public/geo/pune-division-districts.geojson",
        help="Output GeoJSON path (default: public/geo/pune-division-districts.geojson)",
    )
    args = parser.parse_args()

    input_dir = Path(args.input)
    if not input_dir.exists():
        raise FileNotFoundError(
            f"Input directory '{input_dir}' does not exist. Place your .gz GeoJSON files in '{input_dir}' or pass --input <dir>."
        )

    by_name = {}
    for file in input_dir.rglob("*.gz"):
        with gzip.open(file, "rt", encoding="utf-8") as f:
            data = json.load(f)

        if data.get("type") != "FeatureCollection":
            continue

        for feature in data.get("features", []):
            properties = feature.get("properties", {})
            name = (
                properties.get("name")
                or properties.get("dtname")
                or properties.get("dt_name")
                or properties.get("NAME_2")
                or properties.get("DISTRICT")
                or properties.get("district")
                or ""
            )
            key = str(name).strip().lower()
            geometry = feature.get("geometry", {})

            if key in DISTRICTS and geometry.get("type") in ("Polygon", "MultiPolygon"):
                by_name[key] = {
                    "type": "Feature",
                    "properties": {**properties, "name": key.title()},
                    "geometry": geometry,
                }

    if len(by_name) != 5:
        missing = sorted(DISTRICTS - set(by_name.keys()))
        raise ValueError(
            f"Expected 5 districts, found {len(by_name)}. Missing: {missing}. "
            "Check the source GeoJSON property names."
        )

    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(
        json.dumps({"type": "FeatureCollection", "features": list(by_name.values())}),
        encoding="utf-8",
    )

    print(f"Successfully created GeoJSON at {out_path}")
    print("Districts:", len(by_name))


if __name__ == "__main__":
    main()
