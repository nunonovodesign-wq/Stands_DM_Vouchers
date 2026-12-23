// Orquestrador: junta as fontes de stands de automóveis e escreve data/venues.json.
//   OSM + Overture + Foursquare + curadoria -> junção sem repetidos -> ficheiro final
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { CONFIG } from "../js/config.js";
import { fetchOsm } from "./lib/osm.mjs";
import { fetchOverture } from "./lib/overture.mjs";
import { fetchFsq } from "./lib/fsq.mjs";
import { loadCurated } from "./lib/curated.mjs";
import { mergeVenues } from "./lib/merge.mjs";
import { haversine, fixSocials } from "../js/classify.mjs";
import { loadGeoCache, saveGeoCache } from "./lib/geocode.mjs";

// Versão das regras de classificação. Quando muda, a trava de segurança não compara com a execução anterior (o resultado é legitimamente diferente).
const RULES = 1;
const OUT = process.env.OUT_FILE || "data/venues.json";
const countries = (process.env.COUNTRIES || CONFIG.countries.join(",")).split(",").map((s) => s.trim()).filter(Boolean);

await mkdir("data", { recursive: true });
const geoFile = "data/geocode-cache.json";
const geo = await loadGeoCache(geoFile);

// Execução anterior: rede de segurança. Se uma fonte falhar hoje, não perdemos o que ela já tinha dado.
let prev = [];
let prevRules = 0;
try {
  const pj = JSON.parse(await readFile(OUT, "utf8"));
  prev = pj.venues || [];
  prevRules = pj.rules || 0;
} catch {}
const prevById = new Map(prev.map((v) => [v.id, v]));
const fromPrev = (source) => prev.filter((v) => (v.sources || []).includes(source) && !(v.sources || []).includes("curadoria"));

let osm = [];
let osmPlaces = [];
let osmComplete = false;
try {
  osm = await fetchOsm(countries);
  osmComplete = osm.complete !== false;
  osmPlaces = osm.places || [];
} catch (e) {
  console.warn("OSM indisponível (servidores Overpass sobrecarregados):", String(e.message || e).slice(0, 300));
}
if (!osmComplete) {
  // Pedido incompleto ou falhado: junta o que veio agora com o que já tínhamos do OSM (o novo prevalece).
  const old = fromPrev("osm");
  const have = new Set(osm.map((v) => v.id));
  const extra = old.filter((v) => !have.has(v.id));
  osm = [...osm, ...extra];
  console.warn(`OSM incompleto: a manter ${extra.length} stands da execução anterior (${osm.length} no total).`);
}
if (!osm.length && !process.env.ALLOW_EMPTY) console.warn("OSM sem dados e sem cache anterior: a prosseguir com as outras fontes.");

let overture = process.env.SKIP_OVERTURE ? [] : await fetchOverture(countries);
if (!overture.length && !process.env.SKIP_OVERTURE) {
  overture = fromPrev("overture");
  console.warn(`Overture sem resultados: a manter ${overture.length} stands da execução anterior.`);
}
const fsq = process.env.SKIP_FSQ ? [] : await fetchFsq(countries);
const curated = await loadCurated("data/curated.json", geo, prevById);
const community = [];

let venues = mergeVenues([curated, community, osm, overture, fsq]);
console.log(`Junção: ${venues.length} stands (OSM ${osm.length}, Overture ${overture.length}, Foursquare ${fsq.length}, curadoria ${curated.length}, comunidade ${community.length})`);

// Cobertura por cidade (para perceber onde faltam stands). WATCH="Cidade A,Cidade B" muda a lista.
const watch = (process.env.WATCH || "Santa Maria da Feira,Porto,Lisboa,Braga,Coimbra,Aveiro,Faro,Guimarães,Viseu,Leiria,Setúbal,Évora").split(",").map((x) => x.trim()).filter(Boolean);
const cityKey = (c) => String(c || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
for (const w of watch) {
  const vs = venues.filter((v) => cityKey(v.city) === cityKey(w));
  const bySrc = {};
  for (const v of vs) for (const s of v.sources) bySrc[s] = (bySrc[s] || 0) + 1;
  console.log(`Cobertura ${w}: ${vs.length} stands ${JSON.stringify(bySrc)}`);
}
// Cidades e vilas (OSM) sem nenhum stand num raio de 8 km. Lista completa em data/cobertura.json.
const seen = new Set();
const towns = osmPlaces.filter((p) => !seen.has(cityKey(p.name)) && seen.add(cityKey(p.name)));
const km = (a, b) => haversine(a.lat, a.lon, b.lat, b.lon);
const cov = towns.map((t) => {
  const near = venues.filter((v) => km(t, v) < 8);
  return { name: t.name, espacos: near.length, visiveis: near.length };
}).sort((a, b) => a.visiveis - b.visiveis || a.name.localeCompare(b.name, "pt"));
if (towns.length) {
  const empty = cov.filter((c) => c.visiveis === 0);
  console.log(`Cobertura: ${empty.length} de ${towns.length} cidades/vilas sem nenhum stand num raio de 8 km`);
  console.log(`Cobertura (sem stands): ${empty.map((c) => c.name).join(", ")}`);
  await writeFile("data/cobertura.json", JSON.stringify({ generated: new Date().toISOString(), cidades: cov }, null, 1) + "\n");
} else console.log("Cobertura: sem lista de cidades (OSM indisponível nesta execução)");
// Terras para os nomes no mapa (como nos mapas normais: as maiores primeiro, por população). Só se grava com dados novos.
if (osmPlaces.length > 50) {
  const seenP = new Set();
  const list = osmPlaces
    .filter((p) => p.place === "city" || p.place === "town")
    .filter((p) => { const k = `${cityKey(p.name)}|${Math.round(p.lat * 20)}|${Math.round(p.lon * 20)}`; return !seenP.has(k) && seenP.add(k); })
    .map((p) => ({ n: p.name, la: Math.round(p.lat * 1e4) / 1e4, lo: Math.round(p.lon * 1e4) / 1e4, c: p.place, p: p.pop || 0 }));
  if (list.length > 50) {
    await writeFile("data/places.json", JSON.stringify(list) + "\n");
    console.log(`Terras para o mapa: ${list.length} (${list.filter((x) => x.p).length} com população)`);
  }
}
const srcTotals = {};
for (const v of venues) for (const s of v.sources) srcTotals[s] = (srcTotals[s] || 0) + 1;
console.log(`Fontes: ${JSON.stringify(srcTotals)}`);

for (const v of venues) {
  fixSocials(v);
  delete v._overtureConfidence;
  delete v._curated;
  delete v.confidenceFixed;
}
venues.sort((a, b) => a.name.localeCompare(b.name, "pt"));

// Trava de segurança: se o resultado encolher muito, algo falhou; não escreve por cima do bom.
if (prevRules === RULES && prev.length >= 50 && venues.length < prev.length * 0.8 && !process.env.FORCE_WRITE) {
  console.error(`Resultado suspeito: ${venues.length} stands contra ${prev.length} na execução anterior. A manter o ficheiro anterior (FORCE_WRITE=1 para forçar).`);
  await saveGeoCache(geoFile, geo);
  process.exit(0);
}

await saveGeoCache(geoFile, geo);
await writeFile(OUT, JSON.stringify({ generated: new Date().toISOString(), rules: RULES, countries, count: venues.length, venues }) + "\n");
console.log(`Escrito ${OUT}: ${venues.length} stands`);
