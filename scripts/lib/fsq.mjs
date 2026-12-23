// Fonte 3: Foursquare Open Source Places (grátis, Apache 2.0), categoria "Car Dealership". Precisa do segredo HF_TOKEN; sem ele fica desligada.
// O resultado fica em data/fsq-<país>.json e só se volta a pedir passados 45 dias.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, writeFile } from "node:fs/promises";
import { rate, safeUrl } from "../../js/classify.mjs";

const run = promisify(execFile);
const MAX_AGE_DAYS = Number(process.env.FSQ_MAX_AGE_DAYS ?? 45);

export function venueFromFsq(row, iso) {
  if (!row.name) return null;
  const web = row.website ? safeUrl(/^https?:/i.test(row.website) ? row.website : `https://${row.website}`) : "";
  const v = {
    id: `f${String(row.id).replace(/[^a-z0-9]/gi, "").slice(0, 14)}`,
    osm: "",
    name: row.name,
    kind: "stand",
    status: "active",
    lat: Math.round(row.lat * 1e6) / 1e6,
    lon: Math.round(row.lon * 1e6) / 1e6,
    country: iso,
    city: row.locality || "",
    address: [row.address, row.postcode, row.locality].filter(Boolean).join(", "),
    website: web,
    instagram: row.instagram ? safeUrl(`https://www.instagram.com/${String(row.instagram).replace(/^@/, "")}`) : "",
    facebook: row.facebook_id ? safeUrl(`https://www.facebook.com/${row.facebook_id}`) : "",
    hours: "",
    description: "",
    genres: [],
    signals: [],
    sources: ["fsq"],
  };
  return rate(v);
}

export async function fetchFsq(countries) {
  const all = [];
  for (const iso of countries) {
    const file = `data/fsq-${iso.toLowerCase()}.json`;
    let cache = null;
    try { cache = JSON.parse(await readFile(file, "utf8")); } catch {}
    const fresh = cache?.fetched && Date.now() - Date.parse(cache.fetched) < MAX_AGE_DAYS * 864e5;
    let rows = fresh ? cache.rows : null;
    if (!rows) {
      if (!process.env.HF_TOKEN) {
        console.log("FSQ: desligada (falta o segredo HF_TOKEN)");
        rows = cache?.rows || [];
      } else {
        try {
          const { stdout, stderr } = await run("python3", ["scripts/fetch_fsq.py", iso], { maxBuffer: 1 << 28, timeout: 25 * 60000 });
          for (const l of String(stderr || "").split("\n").filter(Boolean)) console.log(l);
          rows = JSON.parse(stdout || "[]");
          if (rows.length) await writeFile(file, JSON.stringify({ fetched: new Date().toISOString(), rows }) + "\n");
        } catch (e) {
          console.warn(`FSQ: falhou (${iso}), a continuar sem dados novos:`, String(e.stderr || e.message || e).slice(-500));
          rows = cache?.rows || [];
        }
      }
    } else console.log(`FSQ: ${rows.length} lugares em cache (${cache.fetched.slice(0, 10)})`);
    const venues = rows.map((r) => venueFromFsq(r, iso)).filter(Boolean);
    console.log(`FSQ: ${iso} -> ${venues.length} lugares`);
    all.push(...venues);
  }
  return all;
}
