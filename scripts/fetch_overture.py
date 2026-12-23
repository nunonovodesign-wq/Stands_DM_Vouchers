#!/usr/bin/env python3
"""Fonte 2: Overture Maps (lugares). Escreve JSON para o stdout."""
import json
import os
import sys
import urllib.request
import duckdb

BBOX = {
    "PT": (-31.5, 29.5, -6.0, 42.3),
    "ES": (-18.5, 27.4, 4.5, 43.9),
    "FR": (-5.5, 41.2, 9.8, 51.2),
    "DE": (5.8, 47.2, 15.1, 55.1),
    "GB": (-8.7, 49.8, 1.9, 60.9),
}

# Só stands de automóveis (novos e usados). Motos, barcos, camiões e oficinas ficam de fora.
CATEGORY_RE = "(^|,)(car_dealer|used_car_dealer|automotive_dealer|car_dealership)(,|$)"
EXCLUDE_PRIMARY_RE = "motorcycle|motorsport|truck|trailer|boat|aircraft|scooter|golf|recreational|commercial_vehicle|tire|repair|parts"

def main(country: str) -> None:
    con = duckdb.connect()
    path = os.environ.get("OVERTURE_PARQUET_GLOB")
    if not path:
        con.sql("INSTALL httpfs; LOAD httpfs; SET s3_region='us-west-2';")
        catalog_url = "https://stac." + "overturemaps.org" + "/catalog.json"
        with urllib.request.urlopen(catalog_url, timeout=30) as resp:
            latest = json.loads(resp.read().decode("utf-8"))["latest"]
        path = f"s3://overturemaps-us-west-2/release/{latest}/theme=places/type=place/*"
        print(f"Overture: versão {latest}", file=sys.stderr)

    cols = {r[0] for r in con.sql(f"DESCRIBE SELECT * FROM read_parquet('{path}')").fetchall()}
    cat_parts = []
    if "taxonomy" in cols:
        cat_parts.append("taxonomy.primary")
    if "categories" in cols:
        cat_parts.append("categories.primary")
        cat_parts.append("array_to_string(categories.alternate, ',')")
    if "basic_category" in cols:
        cat_parts.append("basic_category")
    if not cat_parts:
        raise SystemExit("Overture: sem coluna de categorias reconhecida")
    cat = "concat_ws(',', " + ", ".join(cat_parts) + ")"
    prim_parts = [x for x in ("taxonomy.primary" if "taxonomy" in cols else None, "categories.primary" if "categories" in cols else None) if x]
    prim = "lower(COALESCE(" + ", ".join(prim_parts + ["''"]) + "))" if prim_parts else "''"
    status = "operating_status" if "operating_status" in cols else "NULL"
    websites = "websites" if "websites" in cols else "NULL"
    socials = "socials" if "socials" in cols else "NULL"
    addresses = "addresses" if "addresses" in cols else "NULL"
    conf = "confidence" if "confidence" in cols else "NULL"

    xmin, ymin, xmax, ymax = BBOX[country]
    sql = f"""
    SELECT
      id,
      names.primary AS name,
      {cat} AS category,
      {prim} AS primary_category,
      (bbox.xmin + bbox.xmax) / 2 AS lon,
      (bbox.ymin + bbox.ymax) / 2 AS lat,
      {conf} AS confidence,
      {status} AS operating_status,
      {websites} AS websites,
      {socials} AS socials,
      list_extract({addresses}, 1) AS address
    FROM read_parquet('{path}')
    WHERE bbox.xmin BETWEEN {xmin} AND {xmax}
      AND bbox.ymin BETWEEN {ymin} AND {ymax}
      AND names.primary IS NOT NULL
      AND regexp_matches(lower(COALESCE({cat}, '')), '{CATEGORY_RE}')
      AND NOT regexp_matches({prim}, '{EXCLUDE_PRIMARY_RE}')
    """
    rows = con.sql(sql).fetchall()
    names = ["id", "name", "category", "primary_category", "lon", "lat", "confidence", "operating_status", "websites", "socials", "address"]
    out = []
    for r in rows:
        d = dict(zip(names, r))
        addr = d.get("address") or {}
        if addr.get("country") and addr["country"] != country:
            continue
        out.append(d)
    json.dump(out, sys.stdout, ensure_ascii=False, default=str)

if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "PT")
