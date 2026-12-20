/* =====================================================================
   MONETA — BLOC NÉGOCIÉ DE L'ACTE (3.30, 20/12/2026 ; arbitrages de JFD du 18/12, vocal, soir)
   - Sources du négocié : mails du dossier, enregistrement COMMENTE, instructions orales. Ce lot traite les
     INSTRUCTIONS ORALES données dans MONETA juste avant de monter l'acte (les autres sources suivront).
   - DICTÉE MIXTE : le notaire parle librement ; Claude relève ce qui a été négocié, puis l'outil ne pose de
     questions QUE sur ce qui manque, en proposant ce qu'il a déjà trouvé.
   - Le relevé se fait sur les CHAMPS ENTRE CROCHETS des clauses reprises ([PRIX], [DURÉE]…) et sur les rubriques
     où le clausier offre un CHOIX (étoile / variantes).
   Rien n'est inventé : une valeur non dite reste vide et devient une question.
   ===================================================================== */
import { MODELE, tarif } from "./_lecture.js";
export const VERSION_NEGOCIE = "1.0";

const CONSIGNE = `Tu assistes un notaire qui monte une promesse de vente. Il vient de DICTER librement ce qui a été négocié entre les parties (prix, durée, conditions suspensives, indemnité, dates, etc.).
On te donne : sa DICTÉE ; la liste des CHAMPS à remplir dans le projet (écrits entre crochets, ex. [PRIX]) ; les RUBRIQUES où le clausier propose plusieurs rédactions, avec un extrait de chacune.

Ta tâche :
1. Pour chaque champ dont la dictée donne la valeur, rends cette valeur, rédigée comme elle doit apparaître dans l'acte (montants en chiffres avec « euros », dates en toutes lettres si la dictée le permet), et l'extrait exact de la dictée qui la fonde.
2. Pour chaque rubrique à choix que la dictée tranche clairement, rends la rédaction qui correspond (son identifiant exact) et l'extrait qui la fonde.
3. Liste les QUESTIONS à poser au notaire sur ce qui manque, LIMITÉES aux points de négociation (prix et paiement, indemnité d'immobilisation, durée et dates, conditions suspensives et leurs paramètres, charges et honoraires, jouissance, mobilier, choix entre rédactions) — pas les champs d'état civil, de désignation ou d'adresse, qui viennent des pièces. Une question par point, courte. Si la dictée contient un indice, mets-le en « proposition ».
Règles impératives :
- Tu n'inventes RIEN : une valeur que la dictée ne donne pas reste absente et devient une question.
- Tu n'utilises que les noms de champs et les identifiants de rubriques et de rédactions fournis, recopiés exactement.
- Si la dictée se contredit elle-même, tu ne choisis pas : tu poses la question en citant les deux versions.

Réponds UNIQUEMENT par un objet JSON, sans texte autour :
{"valeurs":[{"champ":"[PRIX]","valeur":"...","extrait":"..."}],"choix":[{"rubrique":"...","clause":"...","extrait":"..."}],"questions":[{"cle":"[CHAMP] ou identifiant de rubrique","question":"...","proposition":"..."}]}`;

export async function analyserNegocie({ texte, champs, rubriques, type }) {
  const cle = process.env.ANTHROPIC_API_KEY;
  if (!cle) { const e = new Error("ANTHROPIC_API_KEY absente des variables d'environnement Vercel du projet MONETA"); e.code = "cle"; throw e; }
  const corps = `TYPE D'ACTE : ${type}\n\nDICTÉE DU NOTAIRE :\n${texte}\n\n`
    + `CHAMPS DU PROJET :\n${champs.length ? champs.join("\n") : "(aucun)"}\n\n`
    + `RUBRIQUES À CHOIX :\n${rubriques.length ? rubriques.map(r => `— ${r.id} : ${r.titre}\n${r.options.map(o => `   · ${o.id}${o.etoile ? " (étoile)" : ""} : ${o.extrait}`).join("\n")}`).join("\n") : "(aucune)"}`;
  const rep = await fetchIA("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": cle, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: MODELE, max_tokens: 4000, temperature: 0, system: CONSIGNE, messages: [{ role: "user", content: corps + "\n\nProduis le JSON." }] }),
  });
  const brut = await rep.text();
  if (!rep.ok) { const e = new Error(`API ${rep.status} : ${brut.slice(0, 300)}`); e.code = "api"; throw e; }
  let j = {}; try { j = JSON.parse(brut); } catch { }
  const sortie = (j.content || []).filter(b => b.type === "text").map(b => b.text).join("\n");
  const m = sortie.match(/\{[\s\S]*\}/); let lu = null; if (m) { try { lu = JSON.parse(m[0]); } catch { } }
  if (!lu) { const e = new Error("réponse de Claude non exploitable"); e.code = "reponse"; throw e; }
  return { ...filtrer(lu, champs, rubriques), modele: MODELE, cout: cout(j.usage) };
}
function cout(u = {}) { const t = tarif(); return ((u.input_tokens || 0) * t.entree + (u.output_tokens || 0) * t.sortie) / 1e6; }
const s = (v, n) => String(v ?? "").trim().slice(0, n);
// garde-fou : seuls les champs, rubriques et rédactions fournis sont gardés
export function filtrer(lu, champs, rubriques) {
  const ch = new Set(champs), rb = new Map(rubriques.map(r => [r.id, new Set(r.options.map(o => o.id))]));
  const valeurs = (Array.isArray(lu.valeurs) ? lu.valeurs : []).filter(v => ch.has(v?.champ) && s(v.valeur, 500))
    .map(v => ({ champ: v.champ, valeur: s(v.valeur, 500), extrait: s(v.extrait, 400) }));
  const choix = (Array.isArray(lu.choix) ? lu.choix : []).filter(c => rb.get(c?.rubrique)?.has(c.clause))
    .map(c => ({ rubrique: c.rubrique, clause: c.clause, extrait: s(c.extrait, 400) }));
  const pris = new Set([...valeurs.map(v => v.champ), ...choix.map(c => c.rubrique)]);
  const questions = (Array.isArray(lu.questions) ? lu.questions : []).filter(q => s(q?.question, 300))
    .map(q => ({ cle: s(q.cle, 120), question: s(q.question, 300), proposition: s(q.proposition, 300) }))
    .filter(q => !pris.has(q.cle)).slice(0, 30);
  return { valeurs, choix, questions };
}

/* ÉTAT DU NÉGOCIÉ : chaque dictée ou réponse est gardée telle quelle, avec sa source, sa date et son auteur.
   Au sein d'une même source, la plus récente l'emporte ; entre sources DIFFÉRENTES, deux valeurs distinctes sont une
   CONTRADICTION : aucune priorité automatique (arbitrage du 18/12), elle est montrée pour être tranchée. */
export const SOURCES = { oral_moneta: "instructions orales (MONETA)", oral_suivi: "instructions orales (SUIVI)", reponse: "réponse aux questions", commente: "enregistrement COMMENTE", mails: "mails du dossier", tranche: "décision" };
const famille = src => (src === "oral_moneta" || src === "oral_suivi" || src === "reponse") ? "oral" : src;
const norme = v => String(v).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
export function etatNegocie(neg) {
  const entrees = Array.isArray(neg?.entrees) ? neg.entrees : [];
  const cles = new Map();   // clé → famille → dernière valeur
  for (const e of entrees) {
    const put = (k, valeur, nature) => {
      if (!cles.has(k)) cles.set(k, { nature, par: new Map() });
      cles.get(k).par.set(famille(e.source), { valeur, source: e.source, le: e.le, par: e.par, extrait: e.extraits?.[k] || "" });
    };
    (e.valeurs || []).forEach(v => put(v.champ, v.valeur, "champ"));
    (e.choix || []).forEach(c => put(c.rubrique, c.clause, "rubrique"));
  }
  const points = [], contradictions = [];
  for (const [k, { nature, par }] of cles) {
    const t = par.get("tranche");
    const lst = [...par.entries()].filter(([f]) => f !== "tranche").map(([, x]) => x);
    if (t) { points.push({ cle: k, nature, ...t, tranche: true }); continue; }
    const distinctes = [...new Map(lst.map(x => [norme(x.valeur), x])).values()];
    if (distinctes.length > 1) contradictions.push({ cle: k, nature, versions: distinctes });
    else points.push({ cle: k, nature, ...lst.sort((a, b) => String(b.le).localeCompare(String(a.le)))[0] });
  }
  // questions encore ouvertes : celles de la dernière analyse dont la clé n'a pas reçu de valeur depuis
  const derniere = [...entrees].reverse().find(e => Array.isArray(e.questions));
  const connues = new Set([...cles.keys()]);
  const questions = (derniere?.questions || []).filter(q => !connues.has(q.cle) && !(neg?.ecartees || []).includes(q.cle));
  return { points, contradictions, questions, entrees: entrees.map(e => ({ source: e.source, libelle: SOURCES[e.source] || e.source, le: e.le, par: e.par, texte: e.texte || "" })) };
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
