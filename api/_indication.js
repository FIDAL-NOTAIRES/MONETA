/* =====================================================================
   MONETA — « POURQUOI CETTE VARIANTE » (2.0, arbitrage JFD du 10/10/2026)
   Quand un point est gardé comme variante, Claude rédige en UNE ligne ce
   que cette rédaction apporte par rapport à la clause de référence de la
   rubrique (la clause étoile, ou à défaut la clause la plus proche).
   Coût de l'ordre d'un dixième de centime par variante ; corrigeable dans
   la fiche de la clause. Même clé et même modèle que la lecture des scans.
   ===================================================================== */
import { MODELE, tarif } from "./_lecture.js";
export const VERSION_INDICATION = "1.0";
const CONSIGNE = `Tu es notaire. On te donne deux rédactions d'une même clause d'acte notarié : la RÉFÉRENCE (clause habituelle) et une VARIANTE.
Dis en UNE SEULE phrase courte (25 mots au plus), en commençant par un verbe à l'indicatif (« Ajoute… », « Supprime… », « Prévoit… », « Restreint… », « Étend… », « Allège… »), ce que la variante change sur le FOND par rapport à la référence : protection d'une partie, condition, délai, garantie, sanction, cas visé.
Ignore les simples différences de mots, de ponctuation ou de mise en forme. Si la variante ne change rien sur le fond, réponds exactement : « Même portée que la référence, rédaction différente. »
Réponds par la phrase seule, sans guillemets ni préambule.`;
export async function indiquer({ reference, variante, rubrique }) {
  const cle = process.env.ANTHROPIC_API_KEY;
  if (!cle) { const e = new Error("ANTHROPIC_API_KEY absente des variables d'environnement Vercel du projet MONETA"); e.code = "cle"; throw e; }
  const rep = await fetchIA("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": cle, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: MODELE, max_tokens: 200, temperature: 0, system: CONSIGNE,
      messages: [{ role: "user", content: `Rubrique : ${rubrique || "?"}\n\nRÉFÉRENCE :\n${String(reference).slice(0, 8000)}\n\nVARIANTE :\n${String(variante).slice(0, 8000)}` }] }),
  });
  const brut = await rep.text();
  if (!rep.ok) { const e = new Error(`API ${rep.status} : ${brut.slice(0, 300)}`); e.code = "api"; throw e; }
  let j = {}; try { j = JSON.parse(brut); } catch { }
  const texte = (j.content || []).filter(b => b.type === "text").map(b => b.text).join(" ").replace(/\s+/g, " ").replace(/^["«\s]+|["»\s]+$/g, "").trim();
  if (!texte) { const e = new Error("réponse vide"); e.code = "reponse"; throw e; }
  const t = tarif(), u = j.usage || {};
  return { texte, modele: MODELE, cout: ((u.input_tokens || 0) * t.entree + (u.output_tokens || 0) * t.sortie) / 1e6 };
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
