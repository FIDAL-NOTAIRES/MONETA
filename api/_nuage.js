/* =====================================================================
   MONETA — NUAGE DE MOTS ET D'IDÉES « DE SORTIE » (3.19, arbitrages de JFD du 30/11/2026, vocal)
   Pour CHAQUE clause gardée au clausier (pas seulement les étoiles), Claude dresse le nuage des mots et des idées qui
   permettent de la RETROUVER au quotidien : ceux du juriste, ceux qu'emploient un client ou un confrère en rendez-vous,
   les situations où elle sert, et quelques marques qui la distinguent des autres clauses de sa rubrique.
   Le nuage est rangé dans la clause (champ « nuage », liste de termes) ; tout outil qui lit MONETA (COMMENTE d'abord)
   s'en sert pour trouver la bonne clause. Généré au rangement, corrigeable à la main dans la fiche de la clause.
   Jamais de nom propre ni de chiffre propre à un dossier. Coût de l'ordre d'un dixième de centime par clause.
   ===================================================================== */
import { MODELE, tarif } from "./_lecture.js";
export const VERSION_NUAGE = "1.0";
const CONSIGNE = `Tu es notaire. On te donne des clauses d'actes notariés déjà anonymisées (les champs entre crochets, comme [PRIX] ou [VENDEUR], sont des emplacements), chacune avec sa rubrique.
Pour CHAQUE clause, dresse son NUAGE : de quinze à trente termes courts (un mot ou une expression de deux à six mots) qui permettront de la retrouver quand on en parle. Mets-y, dans cet ordre :
1) les termes juridiques de la clause (notions, mécanismes, textes cités) ;
2) la façon dont un client ou un confrère en parle en rendez-vous, en mots de tous les jours (par exemple « le vendeur veut rester dans les lieux », « qui paie la taxe foncière ») ;
3) les situations concrètes où la clause sert ;
4) en DERNIER, de deux à cinq termes qui la DISTINGUENT des autres clauses de la même rubrique (« favorable au vendeur », « délai court », « sans indemnité »…).
Interdits : tout nom propre, toute somme, date, durée ou référence propre à un dossier, tout mot anglais. Pas de doublon. Français correct.
Réponds UNIQUEMENT par un objet JSON, sans texte autour : {"nuages": {"<id de la clause>": ["terme", "terme", …], …}}`;
export async function nuager({ clauses, type }) {
  const cle = process.env.ANTHROPIC_API_KEY;
  if (!cle) { const e = new Error("ANTHROPIC_API_KEY absente des variables d'environnement Vercel du projet MONETA"); e.code = "cle"; throw e; }
  const corps = clauses.map(c => `<clause id="${String(c.id).replace(/"/g, "'")}" rubrique="${String(c.rubrique || "").replace(/"/g, "'").slice(0, 160)}">\n${String(c.texte).slice(0, 4000)}\n</clause>`).join("\n\n");
  const rep = await fetchIA("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": cle, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: MODELE, max_tokens: 4000, temperature: 0, system: CONSIGNE,
      messages: [{ role: "user", content: `Type d'acte : ${type || "?"}\n\n${corps}` }] }),
  });
  const brut = await rep.text();
  if (!rep.ok) { const e = new Error(`API ${rep.status} : ${brut.slice(0, 300)}`); e.code = "api"; throw e; }
  let j = {}; try { j = JSON.parse(brut); } catch { }
  const texte = (j.content || []).filter(b => b.type === "text").map(b => b.text).join("").replace(/```json|```/g, "").trim();
  let o = null; try { o = JSON.parse(texte.slice(texte.indexOf("{"), texte.lastIndexOf("}") + 1)); } catch { }
  if (!o || typeof o.nuages !== "object") { const e = new Error("réponse illisible"); e.code = "reponse"; throw e; }
  const ids = new Set(clauses.map(c => String(c.id))), nuages = {};
  for (const [id, liste] of Object.entries(o.nuages)) {
    if (!ids.has(id) || !Array.isArray(liste)) continue;
    const vus = new Set();
    nuages[id] = liste.map(x => String(x || "").replace(/\s+/g, " ").trim()).filter(x => x && x.length <= 80 && !vus.has(x.toLowerCase()) && vus.add(x.toLowerCase())).slice(0, 30);
  }
  const t = tarif(), u = j.usage || {};
  return { nuages, modele: MODELE, cout: ((u.input_tokens || 0) * t.entree + (u.output_tokens || 0) * t.sortie) / 1e6 };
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
