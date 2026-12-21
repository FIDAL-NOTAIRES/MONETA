/* =====================================================================
   MONETA — RELECTURE DE COHÉRENCE DU PROJET (3.35, 20/12/2026 ; arbitrages de JFD du 18/12)
   « Contrôle de cohérence automatique dès que l'acte vient d'être assemblé, avant la première relecture du
   collaborateur ; contrôles simples en code à chaque modification ; relecture par l'IA (10 à 20 centimes) à
   l'assemblage et avant envoi. » Points visés : même prix partout, mêmes noms, dates qui s'enchaînent,
   chaque annexe citée présente. Claude signale, il ne corrige rien.
   ===================================================================== */
import { MODELE, tarif } from "./_lecture.js";
export const VERSION_COHERENCE = "1.1";

const CONSIGNE = `Tu relis, pour un notaire, le PROJET d'un acte (promesse de vente) assemblé à partir de clauses types. Les champs restés entre crochets ([PRIX], [DATE]…) sont volontairement à compléter : ne les signale pas comme des erreurs.

Relève UNIQUEMENT les incohérences internes du projet :
- un même élément chiffré (prix, indemnité, montant du prêt, durée, taux) qui n'a pas la même valeur à deux endroits ;
- une même partie, un même bien ou une même personne désignés différemment (nom, prénom, adresse, lot, cadastre) ;
- des dates ou délais qui ne s'enchaînent pas (ex. date butoir antérieure à la date limite d'une condition, délai de levée incompatible avec la durée de la promesse) ;
- une annexe citée par un numéro qui n'apparaît pas dans la liste des annexes, ou deux pièces sous le même numéro ;
- deux clauses qui se contredisent sur le fond (ex. promesse « sans condition de prêt » et clause de prêt reprise).
Pour chaque point : une phrase de constat, les extraits exacts (courts) qui se contredisent, et la gravité : "bloquant" (l'acte serait faux) ou "a_verifier".
Tu n'inventes rien ; si tout est cohérent, la liste est vide. Vingt points au plus, les plus graves d'abord ; extraits de moins de vingt mots.

Réponds UNIQUEMENT par un objet JSON, sans texte autour :
{"points":[{"gravite":"bloquant|a_verifier","constat":"...","extraits":["...","..."]}]}`;

export async function relireCoherence({ texte, type }) {
  const cle = process.env.ANTHROPIC_API_KEY;
  if (!cle) { const e = new Error("ANTHROPIC_API_KEY absente des variables d'environnement Vercel du projet MONETA"); e.code = "cle"; throw e; }
  const rep = await fetchIA("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": cle, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: MODELE, max_tokens: 8000, temperature: 0, system: CONSIGNE, messages: [{ role: "user", content: `TYPE D'ACTE : ${type}\n\nPROJET :\n${texte}\n\nProduis le JSON.` }] }),
  });
  const brut = await rep.text();
  if (!rep.ok) { const e = new Error(`API ${rep.status} : ${brut.slice(0, 300)}`); e.code = "api"; throw e; }
  let j = {}; try { j = JSON.parse(brut); } catch { }
  const sortie = (j.content || []).filter(b => b.type === "text").map(b => b.text).join("\n");
  const lu = lireReponse(sortie);
  if (!lu) { const e = new Error(`réponse de Claude non exploitable (fin : ${j.stop_reason || "inconnue"} ; ${sortie.length} caractères ; début : « ${sortie.slice(0, 160).replace(/\s+/g, " ")} »)`); e.code = "reponse"; throw e; }
  const t = tarif(), u = j.usage || {};
  return { points: filtrerPoints(lu.points), modele: MODELE, cout: ((u.input_tokens || 0) * t.entree + (u.output_tokens || 0) * t.sortie) / 1e6 };
}
/* 1.1 (21/12/2026) — la réponse est lue même entourée de texte ou COUPÉE par le plafond de longueur : dans ce cas,
   les points complets déjà écrits sont gardés (on referme la liste après le dernier point entier). */
export function lireReponse(sortie) {
  const d = String(sortie || "").indexOf("{"); if (d < 0) return null;
  const t = String(sortie).slice(d), f = t.lastIndexOf("}");
  if (f > 0) { try { const lu = JSON.parse(t.slice(0, f + 1)); if (lu && Array.isArray(lu.points)) return lu; } catch { } }
  for (let i = t.lastIndexOf("}"); i > 0; i = t.lastIndexOf("}", i - 1)) {
    try { const lu = JSON.parse(t.slice(0, i + 1) + "]}"); if (lu && Array.isArray(lu.points)) return lu; } catch { }
  }
  return /"points"\s*:\s*\[\s*\]?\s*$/.test(t.trim()) ? { points: [] } : null;
}
export function filtrerPoints(l) {
  return (Array.isArray(l) ? l : []).filter(p => p && String(p.constat || "").trim()).slice(0, 40).map(p => ({
    gravite: p.gravite === "bloquant" ? "bloquant" : "a_verifier",
    constat: String(p.constat).trim().slice(0, 400),
    extraits: (Array.isArray(p.extraits) ? p.extraits : []).map(x => String(x).trim().slice(0, 240)).filter(Boolean).slice(0, 4) }));
}

/* PLAFOND MENSUEL DES APPELS PAYANTS (18/12/2026, JFD) — tenu par MORNING (/api/plafond) : 10 $ puis paliers de 5 $.
   Palier atteint et non validé par Jean-François Dumetz : l'appel à l'IA n'est pas fait, une réponse « refusée » (429)
   portant le motif est rendue à la place, et l'outil l'affiche comme toute erreur du service. Lecture gardée 60 s ;
   si MORNING ne répond pas, l'appel se fait normalement (une panne du relevé ne bloque pas l'étude). */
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
