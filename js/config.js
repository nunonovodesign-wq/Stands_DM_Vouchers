// Configuração do site. Para alargar a outros países, acrescenta o código ISO aqui
// (ex.: "ES", "FR") e corre "Atualizar dados".
export const CONFIG = {
  siteName: "STANDS MAP",
  repo: "", // GitHub do projeto novo, ex.: "utilizador/stands-map"
  // Supabase do projeto NOVO (login e painel de administração). Vazio = desligado.
  supabaseUrl: "",
  supabaseKey: "",
  countries: ["PT"],
  countryNames: { PT: "Portugal", ES: "España", FR: "France", DE: "Deutschland", GB: "United Kingdom" },
  dataUrl: "data/venues.json",
  mapStyle: "https://tiles.openfreemap.org/styles/dark", // OpenFreeMap: grátis, também para uso comercial
  fallbackStyle: "https://tiles.openfreemap.org/styles/positron",
  center: [-8.0, 39.6],
  zoom: 6,
  overpassEndpoints: [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
  ],
};
