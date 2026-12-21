/* =====================================================================
   MONETA — CONTEXTE DES RUBRIQUES (3.50, 21/12/2026 ; arbitrage de JFD du 21/12)
   Essai du 21/12 : deviner par les TITRES quelles rubriques sont étrangères au contexte d'un dossier ne suffit pas
   (4 rubriques repérées sur 221, dont 3 à tort). Chaque rubrique reçoit donc une ÉTIQUETTE : les contextes dans lesquels
   elle a sa place. Claude les PROPOSE en lisant le titre et la clause étoile ; l'administrateur général les VALIDE ;
   seules les étiquettes validées jouent au montage. Une rubrique sans condition vaut pour tous les dossiers.
   ===================================================================== */
import { MODELE, tarif } from "./_lecture.js";
export const VERSION_CONTEXTE = "1.0";
export const CONTEXTES = { nature: ["terrain", "immeuble", "lot"], usage: ["habitation", "autre"], occupation: ["libre", "bail_habitation", "bail_commercial"],
  financement: ["sans_pret", "pret", "credit_bail"], acquereur: ["particulier", "professionnel"] };

const CONSIGNE = `Tu aides un notaire à préparer le montage automatique d'une promesse de vente à partir d'un clausier.
Pour chaque RUBRIQUE reçue (identifiant, article, titre, extrait de sa clause type), dis si elle n'a sa place QUE dans certains dossiers, selon cinq éléments de contexte :
- nature du bien : "terrain" (terrain à bâtir), "immeuble" (immeuble bâti entier, maison comprise), "lot" (lot de copropriété) ;
- usage : "habitation", "autre" ;
- occupation : "libre", "bail_habitation" (loué, bail d'habitation), "bail_commercial" (loué, bail commercial) ;
- financement de l'acquéreur : "sans_pret", "pret" (prêt classique), "credit_bail" ;
- qualité de l'acquéreur : "particulier", "professionnel" (professionnel de l'immobilier).
Une condition liste les valeurs pour lesquelles la rubrique EST pertinente. Exemples : clauses de copropriété → {"nature":["lot"]} ; condition suspensive de prêt → {"financement":["pret"]} ; délai de rétractation de l'article L. 271-1 du CCH → {"usage":["habitation"],"acquereur":["particulier"]} ; non-application de l'article L. 271-1 : ne la conditionne pas (deux causes possibles) ; bail commercial en cours → {"occupation":["bail_commercial"]}.
RÈGLE DE PRUDENCE : dans le doute, ne conditionne pas. Une rubrique générale (définitions, parties, prix, origine de propriété, diagnostics, clôture…) n'a aucune condition : ne la cite pas. Un lotissement ou un permis de construire peuvent concerner un immeuble bâti : ne les réserve pas aux terrains.
Réponds UNIQUEMENT par un objet JSON, sans texte autour, ne citant que les rubriques conditionnées :
{"rubriques":[{"id":"...","conditions":{"nature":["lot"]},"motif":"quelques mots"}]}`;

export function conditionsPropres(c) {   // ne garde que des valeurs connues ; une clé qui admet toutes les valeurs n'est pas une condition
  const r = {};
  for (const [k, l] of Object.entries(CONTEXTES)) {
    const v = [...new Set((Array.isArray(c?.[k]) ? c[k] : []).filter(x => l.includes(x)))];
    if (v.length && v.length < l.length) r[k] = l.filter(x => v.includes(x));
  }
  return r;
}
export function lireReponse(sortie) {   // lit le JSON même entouré de texte ou coupé (on garde les rubriques complètes)
  const d = String(sortie || "").indexOf("{"); if (d < 0) return null;
  const t = String(sortie).slice(d), f = t.lastIndexOf("}");
  if (f > 0) { try { const lu = JSON.parse(t.slice(0, f + 1)); if (lu && Array.isArray(lu.rubriques)) return lu; } catch { } }
  for (let i = t.lastIndexOf("}"); i > 0; i = t.lastIndexOf("}", i - 1)) {
    try { const lu = JSON.parse(t.slice(0, i + 1) + "]}"); if (lu && Array.isArray(lu.rubriques)) return lu; } catch { }
  }
  return null;
}
export async function proposerContextes({ type, rubriques }) {
  const cle = process.env.ANTHROPIC_API_KEY;
  if (!cle) { const e = new Error("ANTHROPIC_API_KEY absente des variables d'environnement Vercel du projet MONETA"); e.code = "cle"; throw e; }
  const connues = new Set(rubriques.map(r => r.id));
  const liste = rubriques.map(r => `### ${r.id}\nArticle : ${r.article}\nTitre : ${r.titre}\nExtrait : ${r.extrait || "(rubrique sans clause)"}`).join("\n\n");
  const rep = await fetchIA("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": cle, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: MODELE, max_tokens: 8000, temperature: 0, system: CONSIGNE, messages: [{ role: "user", content: `TYPE D'ACTE : ${type}\n\nRUBRIQUES :\n\n${liste}\n\nProduis le JSON.` }] }),
  });
  const brut = await rep.text();
  if (!rep.ok) { const e = new Error(`API ${rep.status} : ${brut.slice(0, 300)}`); e.code = "api"; throw e; }
  let j = {}; try { j = JSON.parse(brut); } catch { }
  const sortie = (j.content || []).filter(b => b.type === "text").map(b => b.text).join("\n");
  const lu = lireReponse(sortie);
  if (!lu) { const e = new Error(`réponse de Claude non exploitable (fin : ${j.stop_reason || "inconnue"} ; début : « ${sortie.slice(0, 160).replace(/\s+/g, " ")} »)`); e.code = "reponse"; throw e; }
  const t = tarif(), u = j.usage || {};
  const propositions = lu.rubriques.filter(x => x && connues.has(String(x.id))).map(x => ({ id: String(x.id), conditions: conditionsPropres(x.conditions), motif: String(x.motif || "").trim().slice(0, 200) }))
    .filter(x => Object.keys(x.conditions).length);
  return { propositions, modele: MODELE, cout: ((u.input_tokens || 0) * t.entree + (u.output_tokens || 0) * t.sortie) / 1e6 };
}

/* Plafond mensuel des appels payants (18/12/2026) — même garde que les autres moteurs payants de MONETA. */
let _plafondLu = null;
async function fetchIA(url, options) {
  if (!_plafondLu || Date.now() - _plafondLu.le > 60000) {
    let bloque = false;
    try { const r = await fetch("https://connexion-omega.vercel.app/api/plafond", { signal: AbortSignal.timeout(5000) }); if (r.ok) bloque = !!(await r.json()).en_attente; } catch (e) { /* MORNING muet : on continue */ }
    _plafondLu = { le: Date.now(), bloque };
  }
  if (_plafondLu.bloque) {
    const message = "Plafond mensuel des appels payants atteint : en attente de validation par Jean-François Dumetz dans MORNING.";
    return new Response(JSON.stringify({ type: "error", error: { type: "plafond", message } }), { status: 429, headers: { "Content-Type": "application/json" } });
  }
  return fetch(url, options);
}
