// Lógica partilhada entre o browser (fallback ao vivo) e o script Node (scripts/fetch-osm.mjs).
// Sem dependências.
//
// Todas as comparações de texto são feitas sem acentos e em minúsculas ("Música" -> "musica"),
// por isso os padrões abaixo não levam acentos.

export const fold = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

// Constrói um regex que só aceita as palavras como palavras inteiras (não dentro de outras).
const words = (...parts) => new RegExp(`(?:^|[^a-z0-9])(?:${parts.join("|")})(?:$|[^a-z0-9])`);

// Os stands não têm géneros.
export const GENRES = {};

// Sinais de música ao vivo no nome ou na descrição (quando não há live_music=yes).
const LIVE_RE = words(
  "ao\\W?vivo", "live", "live\\W?music", "live\\W?club", "concertos?", "bandas?", "palcos?", "gigs?",
  "sala\\W?de\\W?(?:concertos?|espectaculos?|espetaculos?|musica)", "jam\\W?sessions?", "open\\W?mic",
  "microfone\\W?aberto", "tributo", "tribute", "banda\\W?ao\\W?vivo"
);

const UNDERGROUND_RE = words("underground", "subterrane[oa]s?", "clandestin[oa]s?", "alternativ[oa]s?");

// Nomes que denunciam que não é um bar de música (restaurantes, escolas, teatros, hotéis, desporto…).
export const NOISE_NAME = words(
  "auditorio", "anfiteatro", "teatro", "cineteatro", "cinemas?", "escola", "school", "academia", "universidade", "conservatorio",
  "igreja", "capela", "museu", "biblioteca", "hotel", "hostel", "residencial", "churrasqueira", "steak\\W?house", "grill", "restaurante",
  "pizzaria", "pizzeria", "sushi", "hamburgueria", "pastelaria", "padaria", "snack\\W?bar", "acai", "gelataria",
  "clube\\W(?:desportivo|de\\W(?:futebol|golfe|tenis|pesca|caca))", "sports?\\W?bar", "centro\\W?comercial"
);
export const isNoiseName = (name) => NOISE_NAME.test(fold(name));

export const hasLive = (text) => LIVE_RE.test(fold(text));
export const hasUnderground = (text) => UNDERGROUND_RE.test(fold(text));

// Cada espaço guarda a lista de sinais que o levaram a aparecer. A pontuação sai daqui.
export const SIGNAL_LABEL = {
  sala_de_concertos: "Classificado como sala de concertos",
  ao_vivo: "Música ao vivo assinalada",
  genero_nome: "Género no nome",
  genero_etiquetas: "Género nas etiquetas ou descrição",
  underground: "Nome underground ou alternativo",
  clube: "Clube noturno",
  site_ao_vivo: "O site fala de música ao vivo",
  site_genero: "O site indica o género",
  site_eventos: "O site tem eventos agendados",
  agenda_concertos: "Concertos e festas em agendas de eventos",
  ia_alternativo: "A IA leu o que o espaço publica e viu música alternativa",
  ia_ao_vivo: "A IA viu música ao vivo no que o espaço publica",
  nao_alternativo: "A IA leu o que o espaço publica e não viu música alternativa (mainstream ou outra coisa)",
};

export function scoreSignals(sigs) {
  const has = (k) => sigs.includes(k);
  let s = 0;
  if (has("sala_de_concertos")) s += 3;
  if (has("ao_vivo") || has("site_ao_vivo") || has("site_eventos") || has("agenda_concertos") || has("ia_ao_vivo")) s += 2;
  if (has("genero_nome")) s += 2;
  else if (has("genero_etiquetas") || has("ia_alternativo")) s += 3;
  else if (has("site_genero")) s += 2;
  if (has("underground")) s += 1;
  if (has("clube")) s += 1;
  return s;
}

// Critério das estrelas (1 a 5). Os números são editáveis no painel de administração (separador "Estrelas").
// Pontos por sinal: dentro de cada grupo conta só o maior (ao vivo; género).
export const STAR_SIGNALS = {
  base: ["sala_de_concertos", "underground", "clube"],
  live: ["ao_vivo", "site_ao_vivo", "site_eventos", "agenda_concertos", "ia_ao_vivo"],
  genre: ["genero_nome", "genero_etiquetas", "site_genero", "ia_alternativo"],
};
export const DEFAULT_STARS = {
  w: { sala_de_concertos: 3, underground: 1, clube: 1, ao_vivo: 2, site_ao_vivo: 2, site_eventos: 2, agenda_concertos: 2, ia_ao_vivo: 2, genero_nome: 2, genero_etiquetas: 3, site_genero: 2, ia_alternativo: 3 },
  t: [2, 3, 4, 5], // pontos precisos para 2, 3, 4 e 5 estrelas
  bonus: 1, bonusMin: 2, bonusSources: 2, // +1 estrela se tiver 2+ fontes e pelo menos 2 pontos
  floor: { high: 3, medium: 2, low: 1 }, // mínimo garantido pela confiança da varredura
  verified: 5, // verificado à mão
  hideMax: 0, // por omissão esconde-se quem tem até 1 estrela
};

export function pointsOf(signals, w) {
  const has = (k) => signals.includes(k);
  let s = 0;
  for (const k of STAR_SIGNALS.base) if (has(k)) s += Number(w[k]) || 0;
  for (const grp of [STAR_SIGNALS.live, STAR_SIGNALS.genre]) s += Math.max(0, ...grp.filter(has).map((k) => Number(w[k]) || 0));
  return s;
}

export function starsWith(v, c = DEFAULT_STARS) {
  if (v.recommended) return 5; // marcado pelo administrador como recomendado (verificado sozinho já não dá 5★)
  const sigs = v.signals || [];
  // A IA leu o que o espaço publica e não viu nada alternativo: fica na secção mainstream (1 estrela).
  if (sigs.includes("nao_alternativo")) return 1;
  const sc = sigs.length ? pointsOf(sigs, c.w) : v.score || 0;
  const t = [...c.t].map(Number).sort((a, b) => a - b);
  let n = 1 + t.filter((x) => sc >= x).length;
  const src = (v.sources || []).filter((x) => ["osm", "overture", "fsq", "site", "agenda"].includes(x)).length;
  if (sc >= c.bonusMin && src >= c.bonusSources) n += Number(c.bonus) || 0;
  return clamp(Math.max(n, c.floor[v.confidence] || 1));
}
const clamp = (n) => Math.min(5, Math.max(1, Math.round(Number(n) || 1)));

export const stars = (v) => starsWith(v, DEFAULT_STARS);

export const confidenceOf = (score) => (score >= 3 ? "high" : score >= 2 ? "medium" : "low");

// Recalcula pontuação e confiança a partir dos sinais. Uma confiança definida à mão (curadoria) prevalece.
export function rate(v) {
  v.score = scoreSignals(v.signals || []);
  v.confidence = v.confidenceFixed || confidenceOf(v.score);
  return v;
}

// Sinais de um espaço a partir do nome, tipo, descrição e texto de etiquetas.
export function signalsFor({ name, kind, description = "", tagText = "", liveTag = false }) {
  const nameGenres = detectGenres(name);
  const tagGenres = detectGenres(tagText);
  const signals = [];
  if (kind === "music_venue") signals.push("sala_de_concertos");
  if (liveTag || hasLive(`${name} ${description}`)) signals.push("ao_vivo");
  if (nameGenres.length) signals.push("genero_nome");
  else if (tagGenres.length) signals.push("genero_etiquetas");
  if (hasUnderground(name)) signals.push("underground");
  if (kind === "nightclub") signals.push("clube");
  return { signals, genres: [...new Set([...nameGenres, ...tagGenres])] };
}

export const KIND_LABEL = {
  stand: "Stand automóvel",
};

// `bbox` = [sul, oeste, norte, este] (opcional): permite pedir o país por pedaços mais leves.
// Stands de automóveis no OpenStreetMap: shop=car (novos e usados), incluindo os que fecharam.
export function buildQuery(iso, bbox = null) {
  const box = bbox ? `(${bbox.join(",")})` : "";
  return `[out:json][timeout:240];
area["ISO3166-1"="${iso}"][admin_level=2]->.a;
(
  nwr["shop"="car"](area.a)${box};
  nwr["disused:shop"="car"]["name"](area.a)${box};
  nwr["was:shop"="car"]["name"](area.a)${box};
  node["place"~"^(city|town)$"](area.a)${box};
);
out center tags;`;
}

// Só as cidades e vilas (para atribuir a cidade a cada espaço). Pedido leve.
export const buildPlacesQuery = (iso) => `[out:json][timeout:120];
area["ISO3166-1"="${iso}"][admin_level=2]->.a;
node["place"~"^(city|town)$"](area.a);
out tags center;`;

export function detectGenres(text) {
  const t = fold(text).replace(IGNORE_BRANDS, " ");
  return Object.keys(GENRES).filter((g) => GENRES[g].re.test(t));
}

export function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// Aceita apenas http(s). Devolve "" se não for um URL válido.
export function safeUrl(value) {
  if (!value) return "";
  let v = String(value).trim().split(";")[0].trim();
  if (!v) return "";
  if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) v = "https://" + v;
  try {
    const u = new URL(v);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : "";
  } catch {
    return "";
  }
}

function social(value, base) {
  if (!value) return "";
  const v = String(value).trim().split(";")[0].trim();
  if (!v) return "";
  if (/^https?:\/\//i.test(v) || /\./.test(v)) return safeUrl(v);
  return base + encodeURIComponent(v.replace(/^@/, ""));
}

function nearestPlace(lat, lon, places) {
  let best = null;
  let bestD = 20; // km
  for (const p of places) {
    const d = haversine(lat, lon, p.lat, p.lon);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best ? best.name : "";
}

export function normalize(elements, iso) {
  const places = [];
  const venues = [];
  for (const el of elements) {
    const tags = el.tags || {};
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (lat == null || lon == null) continue;
    if (tags.place && !tags.shop) {
      if (tags.name) places.push({ name: tags.name, lat, lon, place: tags.place, pop: Number(String(tags.population || "").replace(/[^0-9]/g, "")) || 0 });
      continue;
    }
    if (!tags.name) continue;
    const shop = tags.shop || tags["disused:shop"] || tags["was:shop"];
    if (!/(^|;)\s*car\s*(;|$)/.test(shop || "")) continue;
    const closed = !tags.shop || tags.opening_hours === "off";
    const street = [tags["addr:street"], tags["addr:housenumber"]].filter(Boolean).join(" ");
    const city = tags["addr:city"] || tags["addr:town"] || tags["addr:village"] || "";
    const type = el.type || "node";
    venues.push({
      id: `${type[0]}${el.id}`,
      osm: `${type}/${el.id}`,
      name: tags.name,
      kind: "stand",
      status: closed ? "closed" : "active",
      lat: Math.round(lat * 1e6) / 1e6,
      lon: Math.round(lon * 1e6) / 1e6,
      country: iso,
      city,
      _needsCity: !city,
      address: [street, tags["addr:postcode"], city].filter(Boolean).join(", "),
      website: safeUrl(tags.website || tags["contact:website"] || tags.url),
      instagram: social(tags["contact:instagram"] || tags.instagram || tags["social:instagram"], "https://www.instagram.com/"),
      facebook: social(tags["contact:facebook"] || tags.facebook || tags["social:facebook"], "https://www.facebook.com/"),
      hours: closed ? "" : tags.opening_hours || "",
      description: tags.description || tags["description:pt"] || "",
      genres: [],
      signals: [],
      sources: ["osm"],
    });
    rate(venues[venues.length - 1]);
  }
  for (const v of venues) {
    if (v._needsCity) v.city = nearestPlace(v.lat, v.lon, places);
    delete v._needsCity;
  }
  venues.places = places;
  return venues;
}
// Muitos espaços têm o Instagram/Facebook guardado no campo do site: passa-os para o campo certo.
export function fixSocials(v) {
  const hostOf = (u) => { try { return new URL(u).hostname.replace(/^(www|m|pt-pt|mobile)\./, ""); } catch { return ""; } };
  const h = hostOf(v.website);
  if (/(^|\.)instagram\.com$/.test(h)) { if (!v.instagram) v.instagram = v.website; v.website = ""; }
  else if (/(^|\.)(facebook|fb)\.com$/.test(h)) { if (!v.facebook) v.facebook = v.website; v.website = ""; }
  return v;
}
