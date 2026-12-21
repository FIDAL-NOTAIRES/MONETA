// ============================================================
// MONETA — les moteurs, en une seule fonction serveur à actions
// (limite de douze fonctions par déploiement sur l'offre gratuite de Vercel)
//   POST /api/moteurs  { action: "decouper", texte }                → moteur de DÉCOUPE (en service)
//                      { action: "ranger", points, rubriques, … }   → moteur de RANGEMENT (en service, 0.6)
//                      { action: "assistant", question, plan, … } → ASSISTANT DE CLASSEMENT (3.7) : répond et propose, n'écrit rien
//                      { action: "nuage", clauses: [{ id, texte, rubrique }], type } → NUAGE de mots et d'idées de chaque clause (3.19)
//                      comparaison : faite DANS LE NAVIGATEUR depuis la 1.5 (mot à mot) et la 1.6 (sens), aucune action serveur
//   GET  /api/moteurs                                               → état des moteurs
// Les règles tournent ici, côté serveur : la page envoie le texte et ne reçoit
// que le résultat, jamais les règles (cœur caché, comme /api/filiation de HISTO).
// ============================================================
import { decouper, VERSION_DECOUPE } from "./_decoupe.js";
import { ranger, VERSION_RANGEMENT } from "./_rangement.js";
import { lire, tarif, VERSION_LECTURE } from "./_lecture.js";
import { neutraliser, VERSION_NEUTRALISATION } from "./_neutraliser.js";
import { indiquer, VERSION_INDICATION } from "./_indication.js";
import { proposer, VERSION_PROPOSITION } from "./_proposer.js";
import { repondre, VERSION_ASSISTANT } from "./_assistant.js";
import { nuager, VERSION_NUAGE } from "./_nuage.js";   // 3.19
import { timingSafeEqual } from "node:crypto";
import { verifierPersonne } from "./_acces.js";
import { actes } from "./_actes.js";   // 3.25 (20/12/2026) — actes en cours (bloc C, socle)
import { VERSION_NEGOCIE } from "./_negocie.js";
import { VERSION_COHERENCE } from "./_coherence.js";
import { VERSION_CONTEXTE } from "./_contexte.js";
import { VERSION_PREEMPTION } from "./_preemption.js";   // 3.40   // 3.35   // 3.30 (20/12/2026) — bloc négocié
import { neon } from "@neondatabase/serverless";   // 2.8 (14/12/2026) — instantané du clausier pour FIDAL Test

const ACTIONS = { decouper: "découpe", ranger: "rangement", lire: "lecture des pages scannées", neutraliser: "neutralisation", indication: "indication de variante", nuage: "nuage de mots", proposer: "propositions de l'IA", assistant: "assistant de classement", comparer: "comparaison", acces: "contrôle du code d'administrateur",
  publier_test: "publication pour les testeurs", lire_test: "lecture de la version des testeurs",
  acte_dossiers: "dossiers de SUIVI", acte_lister: "actes en cours", acte_creer: "ouverture d'un acte", acte_lire: "lecture d'un acte", acte_choix: "choix des clauses", acte_version: "version du projet", acte_clore: "clôture d'un acte", acte_demander: "demande d'accès à un acte", acte_decider: "réponse à une demande d'accès", acte_signee: "signature de la promesse", acte_parties: "parties et dates de naissance", acte_dossier: "pièces et contexte du dossier", acte_contexte_lire: "contexte des rubriques", acte_contexte_proposer: "proposition des contextes", acte_contexte_garder: "validation d'un contexte", acte_retour: "retour du confrère", acte_corriger: "correction d'une clause", acte_corrections_lister: "corrections proposées", acte_correction_trancher: "décision sur une correction", acte_negocie: "analyse du négocié", acte_negocie_repondre: "réponses sur le négocié", acte_negocie_au_notaire: "question envoyée au notaire", acte_negocie_trancher: "point du négocié tranché", acte_a_trancher: "questions à trancher par le notaire", acte_negocie_suivi: "analyse des instructions de SUIVI", acte_comptes_rendus: "comptes rendus COMMENTE", acte_negocie_commente: "analyse d'un compte rendu COMMENTE", acte_annexes: "liste des annexes", acte_coherence: "relecture de cohérence", acte_relu: "projet marqué relu", acte_releve: "projet à la dernière relecture", acte_regles_lire: "règles de l'étude", acte_regles_modifier: "modification d'une règle de l'étude", acte_preemption: "délais de préemption" };
/* 2.8 (14/12/2026, JFD « go ») — MONETA DANS FIDAL TEST : le clausier vit dans le Drive de l'administrateur (droit
   drive.file), qu'un testeur ne peut pas lire. L'administrateur PUBLIE donc un INSTANTANÉ (plan, étoiles et variantes,
   textes neutralisés seulement) dans la base Neon du projet (table moneta_test, une ligne par type d'acte) ;
   « Monter un acte » le lit en mode ?montage, pour toute personne qui a MONETA dans CARNET. Variable : DATABASE_URL. */
const TYPES_TEST = new Set(["promesse-unilaterale", "promesse-synallagmatique"]);
const TAILLE_INSTANTANE = 4_000_000;   // octets, sous la limite de 4,5 Mo des fonctions Vercel
let _tableTest = false;
function baseTest() {
  if (!process.env.DATABASE_URL) { const e = new Error("Base absente : la variable DATABASE_URL n'est pas posée sur le projet moneta (base Neon à relier)."); e.statut = 503; throw e; }
  return neon(process.env.DATABASE_URL);
}
async function tableTest(sql) {
  if (_tableTest) return;
  await sql`CREATE TABLE IF NOT EXISTS moneta_test (type text PRIMARY KEY, contenu jsonb NOT NULL, publie_le timestamptz NOT NULL DEFAULT now(), publie_par text)`;
  _tableTest = true;
}
// ne garde de l'instantané que ce que « Monter un acte » affiche : jamais le texte d'origine (non neutralisé)
function nettoyerInstantane(d) {
  const t = v => String(v ?? "").slice(0, 200000);
  const rubriques = {};
  for (const [id, r] of Object.entries(d?.rubriques || {})) {
    rubriques[id] = { id: t(r.id || id).slice(0, 40), titre: t(r.titre).slice(0, 300), option: !!r.option,
      ...(r.etoile?.clause ? { etoile: { clause: t(r.etoile.clause).slice(0, 60) } } : {}),
      clauses: (Array.isArray(r.clauses) ? r.clauses : []).map(c => ({ id: t(c.id).slice(0, 60), texte: t(c.texte),
        ...(c.indication?.texte ? { indication: { texte: t(c.indication.texte).slice(0, 1000) } } : {}) })) };
  }
  return { reference: t(d?.reference).slice(0, 300), articles: (Array.isArray(d?.articles) ? d.articles : []).map(a => ({ num: Number(a.num) || 0, titre: t(a.titre).slice(0, 300),
    rubriques: (Array.isArray(a.rubriques) ? a.rubriques : []).map(x => t(x).slice(0, 40)).filter(x => rubriques[x]) })), rubriques };
}
// 2.4 — code d'administrateur : posé dans la variable MONETA_CODE_ADMIN du projet Vercel, jamais dans la page.
// Sans variable, personne n'est administrateur (refus par défaut).
function codeValide(code) {
  const attendu = process.env.MONETA_CODE_ADMIN || "";
  if (!attendu || typeof code !== "string" || !code) return false;
  const a = Buffer.from(code), b = Buffer.from(attendu);
  return a.length === b.length && timingSafeEqual(a, b);
}
const TAILLE_MAX = 3_000_000;   // caractères : un acte fait rarement plus de 300 000

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "GET") return res.status(200).json({ moneta: { version: "2.31", garde: "CARNET", base_testeurs: process.env.DATABASE_URL ? "branchée" : "absente", actes_en_cours: process.env.DATABASE_URL ? "branchés" : "base absente", lien_suivi: process.env.MONETA_CLE ? "clé posée" : "clé absente",
    moteurs: { decouper: { etat: "en service", version: VERSION_DECOUPE },
               ranger: { etat: "en service", version: VERSION_RANGEMENT },
               lire: { etat: tarif().disponible ? "en service" : "clé API absente", version: VERSION_LECTURE, ...tarif() },
               neutraliser: { etat: tarif().disponible ? "en service" : "clé API absente", version: VERSION_NEUTRALISATION },
               indication: { etat: tarif().disponible ? "en service" : "clé API absente", version: VERSION_INDICATION },
               proposer: { etat: tarif().disponible ? "en service" : "clé API absente", version: VERSION_PROPOSITION },
               nuage: { etat: tarif().disponible ? "en service" : "clé API absente", version: VERSION_NUAGE },
               assistant: { etat: tarif().disponible ? "en service" : "clé API absente", version: VERSION_ASSISTANT },
               negocie: { etat: tarif().disponible ? "en service" : "clé API absente", version: VERSION_NEGOCIE },
               coherence: { etat: tarif().disponible ? "en service" : "clé API absente", version: VERSION_COHERENCE },
               contexte: { etat: tarif().disponible ? "en service" : "clé API absente", version: VERSION_CONTEXTE },
               preemption: { etat: "en service", version: VERSION_PREEMPTION },
               comparer: { etat: "dans le navigateur", version: "mot à mot 1.0 + sens 1.0" },
               acces: { etat: process.env.MONETA_CODE_ADMIN ? "en service" : "code absent" } } } });
  if (req.method !== "POST") return res.status(405).json({ erreur: { code: "methode", message: "GET ou POST seulement." } });
  let corps = req.body;
  if (typeof corps === "string") { try { corps = JSON.parse(corps); } catch { corps = null; } }
  const action = corps?.action;
  if (!ACTIONS[action]) return res.status(400).json({ erreur: { code: "action", message: `Action inconnue : ${action ?? "(aucune)"}. Attendu : ${Object.keys(ACTIONS).join(", ")}.` } });

  // 2.6 (lot 5 de CARNET, 26/11/2026) — toute action demande une personne connectée ayant MONETA dans CARNET ;
  // la lecture par Claude des pages scannées (payante) demande en plus la « version payante » (niveau 2), comme dans la page.
  const qui = await verifierPersonne(req, "moneta", action === "lire" ? 2 : 1);
  if (!qui.ok) { if (qui.expire) res.setHeader("X-Acces", "carnet"); return res.status(qui.code).json({ erreur: { code: "acces", message: qui.message } }); }

  if (action.startsWith("acte_")) {   // 3.25 — actes en cours
    try { const r = await actes(action, corps, qui); return r.erreur ? res.status(r.statut).json({ erreur: r.erreur }) : res.status(r.statut).json(r.corps); }
    catch (e) { return res.status(e.statut || 500).json({ erreur: { code: "base", message: e.statut ? e.message : "Actes en cours indisponibles : " + e.message } }); }
  }
  if (action === "acces") {
    if (!process.env.MONETA_CODE_ADMIN) return res.status(503).json({ erreur: { code: "code-absent", message: "Le code d'administrateur n'est pas encore posé sur le serveur (variable MONETA_CODE_ADMIN du projet Vercel)." } });
    if (codeValide(corps.code)) return res.status(200).json({ acces: { ok: true } });
    await new Promise(r => setTimeout(r, 600));   // ralentit les essais au hasard
    return res.status(403).json({ erreur: { code: "code", message: "Code incorrect." } });
  }
  if (action === "publier_test" || action === "lire_test") {
    const type = String(corps.type || "");
    if (!TYPES_TEST.has(type)) return res.status(400).json({ erreur: { code: "type", message: "Type d'acte non ouvert aux testeurs." } });
    try {
      const sql = baseTest(); await tableTest(sql);
      if (action === "publier_test") {
        if (!codeValide(corps.code)) return res.status(403).json({ erreur: { code: "droits", message: "Publication réservée aux administrateurs : identifiez-vous avec votre code." } });
        const contenu = nettoyerInstantane(corps.donnees);
        const n = Object.values(contenu.rubriques).reduce((s, r) => s + r.clauses.length, 0);
        if (!contenu.articles.length || !n) return res.status(400).json({ erreur: { code: "vide", message: "Instantané vide : rien à publier." } });
        const json = JSON.stringify(contenu);
        if (Buffer.byteLength(json) > TAILLE_INSTANTANE) return res.status(413).json({ erreur: { code: "taille", message: "Instantané trop lourd pour être publié d'un coup." } });
        const pp = qui.personne, par = (typeof pp === "string" ? pp : [pp?.prenom, pp?.nom].filter(Boolean).join(" ")).slice(0, 120) || null;
        await sql`INSERT INTO moneta_test (type, contenu, publie_le, publie_par) VALUES (${type}, ${json}::jsonb, now(), ${par})
          ON CONFLICT (type) DO UPDATE SET contenu = EXCLUDED.contenu, publie_le = now(), publie_par = EXCLUDED.publie_par`;
        return res.status(200).json({ publie: { type, clauses: n, publie_le: new Date().toISOString() } });
      }
      const r = corps.resume ? await sql`SELECT publie_le, publie_par FROM moneta_test WHERE type = ${type}`
        : await sql`SELECT contenu, publie_le, publie_par FROM moneta_test WHERE type = ${type}`;
      if (!r.length) return res.status(404).json({ erreur: { code: "absent", message: "Aucune version de ce clausier n'a encore été publiée pour les testeurs." } });
      return res.status(200).json({ type, publie_le: r[0].publie_le, publie_par: r[0].publie_par, ...(corps.resume ? {} : { donnees: r[0].contenu }) });
    } catch (e) { return res.status(e.statut || 500).json({ erreur: { code: "base", message: e.statut ? e.message : "Base des testeurs : " + String(e.message || e).slice(0, 200) } }); }
  }
  if (action === "proposer" && !codeValide(corps.code)) return res.status(403).json({ erreur: { code: "droits", message: "Cette action est réservée aux administrateurs : identifiez-vous avec votre code." } });

  if (action === "decouper") {
    const texte = corps.texte;
    if (typeof texte !== "string" || !texte.trim()) return res.status(400).json({ erreur: { code: "texte", message: "Le texte de l'acte est vide." } });
    if (texte.length > TAILLE_MAX) return res.status(413).json({ erreur: { code: "trop-long", message: "Texte trop long pour un seul acte." } });
    try { return res.status(200).json({ decoupe: decouper(texte) }); }
    catch (e) { return res.status(500).json({ erreur: { code: "decoupe", message: "Découpe en échec : " + (e.message || e) } }); }
  }
  if (action === "ranger") {
    const { points, rubriques, texte_acte } = corps;
    if (!Array.isArray(points) || !points.length) return res.status(400).json({ erreur: { code: "points", message: "Aucun point à ranger." } });
    if (!Array.isArray(rubriques) || !rubriques.length) return res.status(400).json({ erreur: { code: "rubriques", message: "Le plan du clausier est vide." } });
    try { return res.status(200).json({ rangement: ranger({ points, rubriques, texte_acte }) }); }
    catch (e) { return res.status(500).json({ erreur: { code: "rangement", message: "Rangement en échec : " + (e.message || e) } }); }
  }
  if (action === "proposer") {
    const { rubrique, etoile, variantes, appui } = corps;
    if (typeof etoile !== "string" || !etoile.trim()) return res.status(400).json({ erreur: { code: "etoile", message: "Clause de référence absente." } });
    try { return res.status(200).json({ proposition: await proposer({ rubrique, etoile, variantes, appui }) }); }
    catch (e) { return res.status(e.code === "cle" ? 503 : 502).json({ erreur: { code: e.code || "proposition", message: "Proposition en échec : " + (e.message || e) } }); }
  }
  if (action === "assistant") {
    const { question, type, plan, clause, passage, historique } = corps;
    if (typeof question !== "string" || !question.trim()) return res.status(400).json({ erreur: { code: "question", message: "La question est vide." } });
    if (!Array.isArray(plan) || !plan.length) return res.status(400).json({ erreur: { code: "plan", message: "Le plan du clausier est vide." } });
    try { return res.status(200).json({ assistant: await repondre({ question, type, plan, clause, passage, historique }) }); }
    catch (e) { return res.status(e.code === "cle" ? 503 : 502).json({ erreur: { code: e.code || "assistant", message: "Assistant en échec : " + (e.message || e) } }); }
  }
  if (action === "indication") {
    const { reference, variante, rubrique } = corps;
    if (typeof reference !== "string" || typeof variante !== "string" || !reference.trim() || !variante.trim()) return res.status(400).json({ erreur: { code: "textes", message: "Deux textes sont nécessaires." } });
    try { return res.status(200).json({ indication: await indiquer({ reference, variante, rubrique }) }); }
    catch (e) { return res.status(e.code === "cle" ? 503 : 502).json({ erreur: { code: e.code || "indication", message: "Indication en échec : " + (e.message || e) } }); }
  }
  if (action === "nuage") {   // 3.19 — nuage de mots et d'idées, douze clauses au plus par appel
    const { clauses, type } = corps;
    if (!Array.isArray(clauses) || !clauses.length || clauses.some(c => !c || typeof c.texte !== "string" || !c.id)) return res.status(400).json({ erreur: { code: "clauses", message: "Aucune clause à traiter." } });
    if (clauses.length > 12 || clauses.reduce((n, c) => n + c.texte.length, 0) > 40000) return res.status(400).json({ erreur: { code: "lot", message: "Lot trop long (douze clauses et 40 000 signes au plus)." } });
    try { return res.status(200).json({ nuage: await nuager({ clauses, type }) }); }
    catch (e) { return res.status(e.code === "cle" ? 503 : 502).json({ erreur: { code: e.code || "nuage", message: "Nuage en échec : " + (e.message || e) } }); }
  }
  if (action === "neutraliser") {
    const { points, nom, type, champs } = corps;   // 3.10 — catalogue des champs du cabinet, transmis à Claude
    if (!Array.isArray(points) || !points.length || points.some(p => !p || typeof p.texte !== "string")) return res.status(400).json({ erreur: { code: "points", message: "Aucun point à neutraliser." } });
    if (points.reduce((n, p) => n + p.texte.length, 0) > 30000) return res.status(400).json({ erreur: { code: "lot", message: "Lot trop long (30 000 signes au plus)." } });
    try { return res.status(200).json({ neutralisation: await neutraliser({ points, nom, type, champs: Array.isArray(champs) ? champs.filter(x => typeof x === "string").slice(0, 300) : [] }) }); }
    catch (e) { return res.status(e.code === "cle" ? 503 : 502).json({ erreur: { code: e.code || "neutralisation", message: "Neutralisation en échec : " + (e.message || e) } }); }
  }
  if (action === "lire") {
    const { pages, nom } = corps;
    if (!Array.isArray(pages) || !pages.length || pages.some(p => !p || typeof p.image !== "string")) return res.status(400).json({ erreur: { code: "pages", message: "Aucune page à lire." } });
    if (pages.length > 6) return res.status(400).json({ erreur: { code: "lot", message: "Six pages au plus par lot." } });
    try { return res.status(200).json({ lecture: await lire({ pages, nom }) }); }
    catch (e) { return res.status(e.code === "cle" ? 503 : 502).json({ erreur: { code: e.code || "lecture", message: "Lecture par Claude en échec : " + (e.message || e) } }); }
  }
  return res.status(501).json({ erreur: { code: "moteur-a-venir", message: `Le moteur de ${ACTIONS[action]} n'est pas encore en service.` } });
}
