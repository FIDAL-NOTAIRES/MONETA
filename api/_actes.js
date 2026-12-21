// MONETA — api/_actes.js — ACTES EN COURS (bloc C, socle, 20/12/2026 ; arbitrage de JFD du 20/12 à 17 h 53, « ok »).
//
// Un acte en cours est enregistré dans la base Neon du projet (table moneta_acte), rattaché à un dossier de SUIVI
// (numéro, intitulé) qui donne d'office le notaire et les collaborateurs. On y garde :
//   - les CHOIX de clauses de « Monter un acte » (au lieu du seul poste) ;
//   - le CHRONOMÈTRE : ouverture de l'acte → premier projet envoyé (arbitrage du 18/12 : mesurer le temps gagné) ;
//   - les VERSIONS du projet, numérotées v1, v2… avec leur date et leurs destinataires (arbitrage du 18/12).
// DROITS (arbitrage du 18/12) : le notaire et les collaborateurs du dossier ; l'administrateur général voit tout ;
// les autres reçoivent un refus — la demande d'accès d'un clic viendra au lot suivant.
// La personne est reconnue par sa connexion CARNET (prénom et nom) ; les membres du dossier sont rapprochés par
// prénom et nom. Le fichier commence par un tiret bas : Vercel n'en fait pas une adresse publique.
import { neon } from "@neondatabase/serverless";
import { analyserNegocie, etatNegocie, delais } from "./_negocie.js";
import { relireCoherence } from "./_coherence.js";
import { CONTEXTES, conditionsPropres, proposerContextes } from "./_contexte.js";   // 3.50
import { etatPreemption, TYPES_PREEMPTION } from "./_preemption.js";

let _table = false, _sql = null;
export function _injecter(f) { _sql = f; _table = false; }   // pour les essais hors ligne
let _analyse = null; export function _injecterAnalyse(f) { _analyse = f; }   // essais : Claude simulé
let _relire = null; export function _injecterRelecture(f) { _relire = f; }   // essais
let _suiviNegocie = null; export function _injecterSuiviNegocie(f) { _suiviNegocie = f; }   // essais : SUIVI simulé
function base() {
  if (_sql) return _sql;
  if (!process.env.DATABASE_URL) { const e = new Error("Base absente : la variable DATABASE_URL n'est pas posée sur le projet moneta."); e.statut = 503; throw e; }
  return neon(process.env.DATABASE_URL);
}
async function table(sql) {
  if (_table) return;
  await sql`CREATE TABLE IF NOT EXISTS moneta_acte (
    id serial PRIMARY KEY, type text NOT NULL, suivi_id integer, dossier_numero text, dossier_intitule text NOT NULL,
    membres jsonb NOT NULL DEFAULT '[]'::jsonb, cree_par text, ouvert_le timestamptz NOT NULL DEFAULT now(),
    choix jsonb NOT NULL DEFAULT '{}'::jsonb, versions jsonb NOT NULL DEFAULT '[]'::jsonb,
    premier_envoi_le timestamptz, clos_le timestamptz, maj_le timestamptz NOT NULL DEFAULT now())`;
  await sql`ALTER TABLE moneta_acte ADD COLUMN IF NOT EXISTS demandes jsonb NOT NULL DEFAULT '[]'::jsonb`;   // lot 2 (20/12/2026)
  await sql`ALTER TABLE moneta_acte ADD COLUMN IF NOT EXISTS signature jsonb`;   // lot 3 (20/12/2026)
  await sql`ALTER TABLE moneta_acte ADD COLUMN IF NOT EXISTS retours jsonb NOT NULL DEFAULT '[]'::jsonb`;   // lot 4 (20/12/2026)
  await sql`ALTER TABLE moneta_acte ADD COLUMN IF NOT EXISTS negocie jsonb NOT NULL DEFAULT '{}'::jsonb`;   // 3.30 (20/12/2026)
  await sql`ALTER TABLE moneta_acte ADD COLUMN IF NOT EXISTS annexes jsonb NOT NULL DEFAULT '[]'::jsonb`;   // 3.34 (20/12/2026)
  await sql`ALTER TABLE moneta_acte ADD COLUMN IF NOT EXISTS coherence jsonb`;   // 3.35 (20/12/2026)
  await sql`ALTER TABLE moneta_acte ADD COLUMN IF NOT EXISTS preemption jsonb`;   // 3.40 (20/12/2026) — délais de préemption
  await sql`ALTER TABLE moneta_acte ADD COLUMN IF NOT EXISTS parties jsonb NOT NULL DEFAULT '[]'::jsonb`;   // 3.43 (21/12/2026) — dates de naissance des parties (capacité, démembrement)
  await sql`ALTER TABLE moneta_acte ADD COLUMN IF NOT EXISTS dossier jsonb NOT NULL DEFAULT '{}'::jsonb`;   // 3.49 (21/12/2026) — pièces attendues avant le montage et contexte du dossier
  await sql`ALTER TABLE moneta_acte ADD COLUMN IF NOT EXISTS releve jsonb`;   // 3.36 (20/12/2026) — date, auteur, version de la dernière relecture
  await sql`CREATE TABLE IF NOT EXISTS moneta_releve (acte_id integer PRIMARY KEY, texte text NOT NULL, le timestamptz NOT NULL DEFAULT now())`;   // 3.36 — texte relu, à part (la liste des actes ne le charge pas)
  // lot 5 (20/12/2026) : corrections de clause proposées depuis un acte en cours, à trancher par un administrateur
  await sql`CREATE TABLE IF NOT EXISTS moneta_correction (id serial PRIMARY KEY, acte_id integer NOT NULL, type text NOT NULL,
    rubrique text NOT NULL, rubrique_titre text, clause_ref text, texte text NOT NULL, circonstances text NOT NULL, dossier text,
    par text, le timestamptz NOT NULL DEFAULT now(), statut text NOT NULL DEFAULT 'attente', tranchee_le timestamptz, tranchee_par text, clause_creee text)`;
  // 3.37 (20/12/2026) — RÈGLES DE L'ÉTUDE, modifiables par l'administrateur général seul, chaque changement au journal
  await sql`CREATE TABLE IF NOT EXISTS moneta_regle (cle text PRIMARY KEY, ordre integer NOT NULL DEFAULT 100, titre text NOT NULL, texte text NOT NULL,
    actif boolean NOT NULL DEFAULT true, seuils jsonb NOT NULL DEFAULT '{}'::jsonb, maj_le timestamptz NOT NULL DEFAULT now(), maj_par text)`;
  await sql`CREATE TABLE IF NOT EXISTS moneta_contexte (type text NOT NULL, rubrique text NOT NULL, conditions jsonb NOT NULL DEFAULT '{}'::jsonb, statut text NOT NULL DEFAULT 'propose',
    motif text, propose_par text, valide_par text, maj_le timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (type, rubrique))`;   // 3.50 (21/12/2026) — contexte des rubriques
  await sql`CREATE TABLE IF NOT EXISTS moneta_regle_journal (id serial PRIMARY KEY, cle text NOT NULL, le timestamptz NOT NULL DEFAULT now(), par text, avant jsonb, apres jsonb)`;
  for (const r of REGLES_DEPART)
    await sql`INSERT INTO moneta_regle (cle, ordre, titre, texte, seuils, maj_par) VALUES (${r.cle}, ${r.ordre}, ${r.titre}, ${r.texte}, ${JSON.stringify(r.seuils || {})}::jsonb, 'règle de départ (arbitrages du 18/12/2026)')
      ON CONFLICT (cle) DO NOTHING`;
  _table = true;
}
/* 3.37 (20/12/2026, arbitrage de JFD du 18/12) — RÈGLES DE L'ÉTUDE : les politiques internes arrêtées par JFD, réunies dans un
   écran lisible par tous et modifiable par l'administrateur général seul. Les seuils chiffrés sont repris dans le texte par
   {nom} et seront lus par les alertes de MONETA au lieu d'être figés dans le code. Une règle n'est jamais effacée : on la
   désactive. Les règles de départ ne sont posées qu'une fois (une règle modifiée n'est jamais remise à l'état de départ). */
export const REGLES_DEPART = [
  { cle: "entree_anticipee", ordre: 10, titre: "Pas d'entrée dans les lieux avant la vente",
    texte: "L'étude n'accepte jamais d'entrée dans les lieux avant la vente : pas de convention d'occupation précaire. Si la demande apparaît, MONETA la signale avec cette règle." },
  { cle: "indemnite_immobilisation", ordre: 20, titre: "Indemnité d'immobilisation", seuils: { annoncee: 10, versee: 5 },
    texte: "Indemnité annoncée à {annoncee} % du prix, versée à hauteur de {versee} % (séquestre à l'étude) ; le solde est versé à la suite de la réalisation de la dernière condition suspensive." },
  { cle: "vente_prealable", ordre: 30, titre: "Condition de vente préalable",
    texte: "Pas de promesse sous condition suspensive de vente préalable du bien de l'acquéreur si celui-ci n'a pas déjà signé sa propre promesse de vente." },
  { cle: "capacite", ordre: 40, titre: "Capacité des parties", seuils: { alerte: 80, certificat: 85 },
    texte: "Dès {alerte} ans : « Connaissez-vous le client ou avez-vous pu échanger avec lui pour vous assurer de sa capacité ? » Après {certificat} ans : « Usage de l'office : demande de certificat médical à prévoir. » Alerte possible à tout âge en cas de doute." },
  { cle: "acquisition_plusieurs", ordre: 50, titre: "Acquisition à plusieurs",
    texte: "Pas de clause d'accroissement (tontine), jugée très dangereuse : préférer les testaments et une répartition selon l'apport de chacun. S'ils ne sont pas mariés, leur recommander des testaments et un PACS." },
  { cle: "pret_avant_2016", ordre: 60, titre: "Prêt du vendeur antérieur au 1er juillet 2016",
    texte: "La demande de décompte de remboursement anticipé est mise en attente de la validation du collaborateur. Alerte : « Attention : prêt antérieur au 1er juillet 2016. Le décompte de remboursement anticipé peut être facturé selon le contrat. Merci de vérifier auprès du conseiller bancaire avant d'en faire la demande. »" },
  { cle: "taille_dossier", ordre: 80, titre: "Taille du dossier pour le logiciel métier", seuils: { limite: 100, alerte: 80 },
    texte: "Le logiciel métier accepte {limite} Mo au plus (vérifié le 20/12/2026). Au-delà de {alerte} Mo pour l'acte et ses annexes, MONETA invite à compresser les pièces avant de les verser ; pas de compression d'office." },
  { cle: "transmission_projet", ordre: 70, titre: "Transmission du projet",
    texte: "On ne freine jamais la transmission d'un projet : les parties doivent le lire et l'approuver le plus en amont possible. Les manques sont signalés, sans bloquer l'envoi. Seules la signature et la notification de la promesse attendent une documentation de copropriété complète." },
];
const vueRegle = r => ({ cle: r.cle, ordre: r.ordre, titre: r.titre, texte: r.texte, actif: r.actif, seuils: r.seuils || {}, maj_le: r.maj_le, maj_par: r.maj_par });
const TYPES = new Set(["promesse-unilaterale", "promesse-synallagmatique", "vente", "donation-immeuble", "donation-parts", "statuts-sci"]);
const t = (v, n) => String(v ?? "").trim().slice(0, n);
export const cleNom = (prenom, nom) => (String(prenom || "") + " " + String(nom || "")).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]+/g, " ").trim();
const nomDe = p => (typeof p === "string" ? p : [p?.prenom, p?.nom].filter(Boolean).join(" ")).slice(0, 120);

function estMembre(acte, qui) {
  if (qui.admin) return true;
  const k = cleNom(qui.personne?.prenom, qui.personne?.nom);
  return !!k && (acte.membres || []).some(m => cleNom(m.prenom, m.nom) === k);
}
// Lot 2 (20/12/2026, arbitrage de JFD du 18/12) : DEMANDE D'ACCÈS d'un clic — un collaborateur hors du dossier
// (ex. remplacer un absent) demande l'accès ; le NOTAIRE du dossier (ou l'administrateur général) accepte ou refuse.
function estNotaire(acte, qui) {
  if (qui.admin) return true;
  const k = cleNom(qui.personne?.prenom, qui.personne?.nom);
  return !!k && (acte.membres || []).some(m => m.role === "notaire" && cleNom(m.prenom, m.nom) === k);
}
/* 3.36 (20/12/2026, arbitrage de JFD du 18/12) — CE QUI A CHANGÉ DEPUIS LA RELECTURE. Le texte du projet est gardé au moment
   de chaque version enregistrée (le collaborateur l'a relu avant envoi) ou quand il marque le projet « relu » ; la page le compare
   au projet du moment, mot à mot, sur le poste. Seul le dernier repère est gardé. */
const TAILLE_RELEVE = 1_000_000;   // signes
function metaReleve(r) { return r && r.le ? { le: r.le, par: r.par || null, version: r.version ?? null, origine: r.origine, signes: r.signes || 0 } : null; }
function nouveauReleve(texte, par, version, origine) {
  const tx = String(texte ?? "");
  if (!tx.trim()) return null;
  if (tx.length > TAILLE_RELEVE) return { trop: true };
  return { texte: tx, meta: { le: new Date().toISOString(), par, version, origine, signes: tx.length } };
}
async function garderReleve(sql, id, rel) {
  await sql`INSERT INTO moneta_releve (acte_id, texte, le) VALUES (${id}, ${rel.texte}, now()) ON CONFLICT (acte_id) DO UPDATE SET texte = EXCLUDED.texte, le = now()`;
  await sql`UPDATE moneta_acte SET releve = ${JSON.stringify(rel.meta)}::jsonb WHERE id = ${id}`;
}
function vue(a, qui) {
  const ouvert = new Date(a.ouvert_le).getTime(), envoi = a.premier_envoi_le ? new Date(a.premier_envoi_le).getTime() : null;
  return { id: a.id, type: a.type, suivi_id: a.suivi_id, dossier_numero: a.dossier_numero, dossier_intitule: a.dossier_intitule,
    membres: a.membres, cree_par: a.cree_par, ouvert_le: a.ouvert_le, premier_envoi_le: a.premier_envoi_le, clos_le: a.clos_le,
    versions: a.versions, choix: a.choix, annexes: a.annexes || [], parties: a.parties || [], dossier: a.dossier || {}, coherence: a.coherence || null, relu: metaReleve(a.releve), preemption: etatPreemption(a.preemption), signature: a.signature || null, retours: a.retours || [], membre: estMembre(a, qui), decide: estNotaire(a, qui),
    demandes_attente: (a.demandes || []).filter(d => d.statut === "attente").length,
    au_notaire: (() => { const q = (a.negocie?.questions_notaire || []).filter(x => x.statut === "attente").map(x => delais(x.envoyee_le));
      return { attente: q.length, relancees: q.filter(x => x.relance).length, a_voir: q.filter(x => x.prevenir_collaborateur).length }; })(),
    ma_demande: (() => { const k = cleNom(qui.personne?.prenom, qui.personne?.nom); const d = (a.demandes || []).filter(x => cleNom(x.prenom, x.nom) === k).pop(); return d ? { statut: d.statut, le: d.le } : null; })(),
    chrono_minutes: Math.round(((envoi || Date.now()) - ouvert) / 60000), chrono_arrete: !!envoi };
}

// Lot 3 (20/12/2026, arbitrage de JFD du 18/12) : à la SIGNATURE DE LA PROMESSE, les dates partent dans SUIVI comme
// échéances du dossier (prêt, levée d'option ou des conditions, date butoir de réitération), sans ressaisie.
async function envoyerASuivi(corps) {
  const url = String(process.env.SUIVI_URL || "https://suivi-pi-orcin.vercel.app").replace(/\/+$/, "") + "/api/suivi?action=echeances_moneta";
  if (!process.env.MONETA_CLE) return { non_configure: true };
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "x-moneta-cle": process.env.MONETA_CLE }, body: JSON.stringify(corps), signal: AbortSignal.timeout(8000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.erreur) return { refuse: true, message: j.erreur || "SUIVI refuse l'envoi." };
    return j;
  } catch { return { injoignable: true }; }
}
const dateIso = v => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)) ? v : null;

// 3.32 — instructions sur le négocié notées dans SUIVI pour un dossier (lecture seule, clé MONETA_CLE)
async function negocieSuivi(dossierId) {
  const url = String(process.env.SUIVI_URL || "https://suivi-pi-orcin.vercel.app").replace(/\/+$/, "") + "/api/suivi?action=negocie_moneta&dossier=" + encodeURIComponent(dossierId);
  if (!process.env.MONETA_CLE) return { erreur: "lien avec SUIVI non configuré (MONETA_CLE)", notes: [] };
  try {
    const r = await fetch(url, { headers: { "x-moneta-cle": process.env.MONETA_CLE }, signal: AbortSignal.timeout(5000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { erreur: j?.erreur || "SUIVI refuse la lecture", notes: [] };
    return { notes: (Array.isArray(j.notes) ? j.notes : []).map(n => ({ id: Number(n.id), texte: t(n.texte, 2000), date_evt: t(n.date_evt, 10) })).filter(n => n.id && n.texte) };
  } catch { return { erreur: "SUIVI injoignable", notes: [] }; }
}
// Dossiers de SUIVI (lecture seule), par la clé partagée MONETA_CLE posée sur les deux projets
async function dossiersSuivi() {
  const url = String(process.env.SUIVI_URL || "https://suivi-pi-orcin.vercel.app").replace(/\/+$/, "") + "/api/suivi?action=dossiers_moneta";
  if (!process.env.MONETA_CLE) return { non_configure: true, dossiers: [] };
  let r;
  try { r = await fetch(url, { headers: { "x-moneta-cle": process.env.MONETA_CLE }, signal: AbortSignal.timeout(8000) }); }
  catch { return { injoignable: true, dossiers: [] }; }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { refuse: true, message: j?.erreur || "SUIVI refuse la lecture.", dossiers: [] };
  return { dossiers: Array.isArray(j.dossiers) ? j.dossiers : [] };
}

export async function actes(action, corps, qui) {
  const sql = base(); await table(sql);
  const par = nomDe(qui.personne) || null;
  const nonMembre = () => ({ statut: 403, erreur: { code: "membre", message: "Cet acte est réservé au notaire et aux collaborateurs du dossier. La demande d'accès arrive au prochain lot ; d'ici là, voyez le notaire." } });
  const charger = async id => { const [a] = await sql`SELECT * FROM moneta_acte WHERE id = ${Number(id) || 0}`; return a || null; };

  if (action === "acte_dossiers") return { statut: 200, corps: await dossiersSuivi() };
  /* 3.50 (21/12/2026, arbitrage de JFD) — CONTEXTE DES RUBRIQUES : étiquettes proposées par Claude, validées par l'administrateur
     général ; tout le monde les lit, lui seul propose, valide ou modifie. Une étiquette validée n'est jamais écrasée par une proposition. */
  if (action.startsWith("acte_contexte_")) {
    const type = t(corps.type, 60); if (!type) return { statut: 400, erreur: { code: "type", message: "Type d'acte manquant." } };
    const lire = async () => (await sql`SELECT rubrique, conditions, statut, motif, propose_par, valide_par, maj_le FROM moneta_contexte WHERE type = ${type} ORDER BY rubrique`);
    if (action === "acte_contexte_lire") return { statut: 200, corps: { etiquettes: await lire(), modifiable: !!qui.admin } };
    if (!qui.admin) return { statut: 403, erreur: { code: "admin", message: "Le contexte des rubriques n'est modifiable que par l'administrateur général." } };
    if (action === "acte_contexte_proposer") {
      const rubriques = (Array.isArray(corps.rubriques) ? corps.rubriques : []).slice(0, 70).map(r => ({ id: t(r.id, 40), article: t(r.article, 160), titre: t(r.titre, 200), extrait: t(r.extrait, 600) })).filter(r => r.id && r.titre);
      if (!rubriques.length) return { statut: 400, erreur: { code: "rubriques", message: "Aucune rubrique à lire." } };
      let r; try { r = await proposerContextes({ type, rubriques }); }
      catch (e) { return { statut: e.code === "cle" ? 503 : 502, erreur: { code: e.code || "ia", message: "Proposition des contextes en échec : " + e.message } }; }
      for (const x of r.propositions)
        await sql`INSERT INTO moneta_contexte (type, rubrique, conditions, statut, motif, propose_par, maj_le) VALUES (${type}, ${x.id}, ${JSON.stringify(x.conditions)}::jsonb, 'propose', ${x.motif || null}, ${"Claude (" + r.modele + ")"}, now())
          ON CONFLICT (type, rubrique) DO UPDATE SET conditions = EXCLUDED.conditions, motif = EXCLUDED.motif, propose_par = EXCLUDED.propose_par, maj_le = now() WHERE moneta_contexte.statut <> 'valide'`;
      return { statut: 200, corps: { lues: rubriques.length, proposees: r.propositions.length, cout: r.cout, etiquettes: await lire() } };
    }
    if (action === "acte_contexte_garder") {
      if (corps.tout === true) await sql`UPDATE moneta_contexte SET statut = 'valide', valide_par = ${par}, maj_le = now() WHERE type = ${type} AND statut = 'propose'`;
      else {
        const rubrique = t(corps.rubrique, 40); if (!rubrique) return { statut: 400, erreur: { code: "rubrique", message: "Rubrique manquante." } };
        const c = conditionsPropres(corps.conditions);
        await sql`INSERT INTO moneta_contexte (type, rubrique, conditions, statut, valide_par, maj_le) VALUES (${type}, ${rubrique}, ${JSON.stringify(c)}::jsonb, 'valide', ${par}, now())
          ON CONFLICT (type, rubrique) DO UPDATE SET conditions = EXCLUDED.conditions, statut = 'valide', valide_par = EXCLUDED.valide_par, maj_le = now()`;
      }
      return { statut: 200, corps: { etiquettes: await lire() } };
    }
    return { statut: 400, erreur: { code: "action", message: "Action inconnue." } };
  }
  if (action === "acte_regles_lire") {   // 3.37 — tout le monde lit ; le journal est réservé à l'administrateur général
    const regles = (await sql`SELECT * FROM moneta_regle ORDER BY ordre, cle`).map(vueRegle);
    const journal = qui.admin ? await sql`SELECT id, cle, le, par, avant, apres FROM moneta_regle_journal ORDER BY id DESC LIMIT 50` : undefined;
    return { statut: 200, corps: { regles, modifiable: !!qui.admin, journal } };
  }
  if (action === "acte_regles_modifier") {   // 3.37 — administrateur général seul
    if (!qui.admin) return { statut: 403, erreur: { code: "admin", message: "Les règles de l'étude ne sont modifiables que par l'administrateur général." } };
    const titre = t(corps.titre, 200), texte = t(corps.texte, 4000);
    if (!titre || !texte) return { statut: 400, erreur: { code: "regle", message: "Intitulé et texte de la règle obligatoires." } };
    const seuils = {};
    for (const [k, v] of Object.entries(corps.seuils && typeof corps.seuils === "object" ? corps.seuils : {}).slice(0, 12)) {
      const n = Number(String(v).replace(",", "."));
      if (/^[a-z_]{1,30}$/.test(k) && Number.isFinite(n)) seuils[k] = n;
    }
    const manquants = [...texte.matchAll(/\{([a-z_]{1,30})\}/g)].map(m => m[1]).filter(k => !(k in seuils));
    if (manquants.length) return { statut: 400, erreur: { code: "seuil", message: `Seuil sans valeur dans le texte : {${manquants.join("}, {")}}.` } };
    let cle = t(corps.cle, 40);
    const [avant] = cle ? await sql`SELECT * FROM moneta_regle WHERE cle = ${cle}` : [];
    if (cle && !avant) return { statut: 404, erreur: { code: "regle", message: "Règle introuvable." } };
    if (!cle) cle = "regle_" + Date.now().toString(36);
    const actif = corps.actif !== false, ordre = avant ? (Number.isInteger(corps.ordre) ? corps.ordre : avant.ordre) : (Number.isInteger(corps.ordre) ? corps.ordre : 1000);
    const [apres] = await sql`INSERT INTO moneta_regle (cle, ordre, titre, texte, actif, seuils, maj_le, maj_par) VALUES (${cle}, ${ordre}, ${titre}, ${texte}, ${actif}, ${JSON.stringify(seuils)}::jsonb, now(), ${par})
      ON CONFLICT (cle) DO UPDATE SET ordre = EXCLUDED.ordre, titre = EXCLUDED.titre, texte = EXCLUDED.texte, actif = EXCLUDED.actif, seuils = EXCLUDED.seuils, maj_le = now(), maj_par = EXCLUDED.maj_par RETURNING *`;
    await sql`INSERT INTO moneta_regle_journal (cle, par, avant, apres) VALUES (${cle}, ${par}, ${avant ? JSON.stringify(vueRegle(avant)) : null}::jsonb, ${JSON.stringify(vueRegle(apres))}::jsonb)`;
    return { statut: 200, corps: { regle: vueRegle(apres) } };
  }

  // Lot 5 (arbitrages de JFD du 18/12) : la correction d'une clause par un collaborateur dans un acte monté remonte comme
  // PROPOSITION pour le clausier, avec les CIRCONSTANCES du dossier ; un administrateur l'adopte comme VARIANTE (jamais à la
  // place de l'étoile) ou l'écarte. Liste et décision réservées aux administrateurs (administrateur général pour l'instant).
  if (action === "acte_corrections_lister") {
    if (!qui.admin) return { statut: 403, erreur: { code: "admin", message: "Réservé aux administrateurs du clausier." } };
    const l = await sql`SELECT * FROM moneta_correction WHERE statut = 'attente' ORDER BY le LIMIT 200`;
    return { statut: 200, corps: { corrections: l } };
  }
  if (action === "acte_correction_trancher") {
    if (!qui.admin) return { statut: 403, erreur: { code: "admin", message: "Réservé aux administrateurs du clausier." } };
    const dec = corps.decision === "adoptee" ? "adoptee" : corps.decision === "ecartee" ? "ecartee" : null;
    if (!dec) return { statut: 400, erreur: { code: "decision", message: "Décision illisible." } };
    const [c] = await sql`UPDATE moneta_correction SET statut = ${dec}, tranchee_le = now(), tranchee_par = ${par}, clause_creee = ${t(corps.clause_creee, 40) || null}
      WHERE id = ${Number(corps.cid) || 0} AND statut = 'attente' RETURNING *`;
    if (!c) return { statut: 400, erreur: { code: "correction", message: "Correction introuvable ou déjà tranchée." } };
    return { statut: 200, corps: { correction: c } };
  }
  if (action === "acte_lister") {
    const lignes = await sql`SELECT * FROM moneta_acte WHERE clos_le IS NULL ORDER BY maj_le DESC LIMIT 200`;
    return { statut: 200, corps: { actes: lignes.map(a => { const v = vue(a, qui); delete v.choix; if (!v.membre) { delete v.versions; delete v.relu; } return v; }) } };
  }
  if (action === "acte_creer") {
    const type = t(corps.type, 40);
    if (!TYPES.has(type)) return { statut: 400, erreur: { code: "type", message: "Type d'acte inconnu." } };
    const intitule = t(corps.dossier_intitule, 200);
    if (!intitule) return { statut: 400, erreur: { code: "dossier", message: "Indiquez le dossier." } };
    let membres = (Array.isArray(corps.membres) ? corps.membres : []).slice(0, 6)
      .map(m => ({ prenom: t(m.prenom, 60), nom: t(m.nom, 80), adresse: t(m.adresse, 160), role: m.role === "notaire" ? "notaire" : "collaborateur" }))
      .filter(m => m.nom || m.prenom);
    // celui qui ouvre l'acte en est membre d'office
    if (qui.personne && !membres.some(m => cleNom(m.prenom, m.nom) === cleNom(qui.personne.prenom, qui.personne.nom)))
      membres.push({ prenom: t(qui.personne.prenom, 60), nom: t(qui.personne.nom, 80), adresse: "", role: "collaborateur" });
    const [a] = await sql`INSERT INTO moneta_acte (type, suivi_id, dossier_numero, dossier_intitule, membres, cree_par, choix)
      VALUES (${type}, ${Number(corps.suivi_id) || null}, ${t(corps.dossier_numero, 40) || null}, ${intitule}, ${JSON.stringify(membres)}::jsonb, ${par},
        ${JSON.stringify(corps.choix && typeof corps.choix === "object" ? corps.choix : {})}::jsonb) RETURNING *`;
    return { statut: 200, corps: { acte: vue(a, qui) } };
  }
  /* 3.31 — ÉCRAN « À TRANCHER » du notaire : questions du négocié qui lui ont été envoyées, dans tous ses actes en cours */
  if (action === "acte_a_trancher") {
    const lignes = await sql`SELECT * FROM moneta_acte WHERE clos_le IS NULL AND negocie ? 'questions_notaire' ORDER BY maj_le DESC LIMIT 300`;
    const questions = [];
    for (const x of lignes) {
      if (!estNotaire(x, qui)) continue;
      const etat = etatNegocie(x.negocie);
      etat.contradictions.filter(c => c.au_notaire).forEach(c => questions.push({ acte_id: x.id, type: x.type,
        dossier: (x.dossier_numero ? x.dossier_numero + " — " : "") + x.dossier_intitule, cle: c.cle, nature: c.nature, versions: c.versions, au_notaire: c.au_notaire }));
    }
    return { statut: 200, corps: { questions } };
  }
  const a = await charger(corps.id);
  if (!a) return { statut: 404, erreur: { code: "absent", message: "Acte introuvable." } };
  if (action === "acte_demander") {   // lot 2 — ouvert à toute personne qui a MONETA dans CARNET
    if (estMembre(a, qui)) return { statut: 400, erreur: { code: "deja", message: "Vous avez déjà accès à cet acte." } };
    const k = cleNom(qui.personne?.prenom, qui.personne?.nom);
    if (!k) return { statut: 400, erreur: { code: "personne", message: "Votre nom n'est pas connu de CARNET : impossible de demander l'accès." } };
    const dem = Array.isArray(a.demandes) ? a.demandes : [];
    if (dem.some(d => d.statut === "attente" && cleNom(d.prenom, d.nom) === k)) return { statut: 400, erreur: { code: "attente", message: "Votre demande est déjà en attente auprès du notaire." } };
    const d = { prenom: t(qui.personne.prenom, 60), nom: t(qui.personne.nom, 80), motif: t(corps.motif, 300), le: new Date().toISOString(), statut: "attente" };
    await sql`UPDATE moneta_acte SET demandes = ${JSON.stringify(dem.concat([d]))}::jsonb WHERE id = ${a.id}`;
    return { statut: 200, corps: { ok: true } };
  }
  if (!estMembre(a, qui)) return nonMembre();

  if (action === "acte_lire") {
    const v = vue(a, qui); if (v.decide) v.demandes = a.demandes || [];
    v.corrections = await sql`SELECT id, rubrique, texte, circonstances, par, le, statut FROM moneta_correction WHERE acte_id = ${a.id} ORDER BY le`;
    v.negocie = etatNegocie(a.negocie);
    if (a.suivi_id) {   // 3.32 — instructions sur le négocié données dans SUIVI et pas encore analysées
      const r = await (_suiviNegocie || negocieSuivi)(a.suivi_id), lues = new Set((a.negocie?.suivi_lues || []).map(Number));
      v.negocie.suivi = r.erreur ? { erreur: r.erreur, nouvelles: [] } : { nouvelles: r.notes.filter(n => !lues.has(Number(n.id))) };
    }
    return { statut: 200, corps: { acte: v } };
  }
  /* 3.30 — BLOC NÉGOCIÉ (arbitrages de JFD du 18/12) : dictée libre du notaire, relevé par Claude des valeurs des champs et
     des choix entre rédactions, questions sur ce qui manque ; réponses enregistrées comme instructions orales. */
  /* 3.33 — SOURCE COMMENTE (arbitrage de JFD du 20/12) : seul celui qui a tenu le rendez-vous (ou l'administrateur général)
     voit ses comptes rendus et les verse ; les membres du dossier ne voient que les valeurs relevées, jamais la transcription.
     Les comptes rendus sont lus dans la base partagée avec COMMENTE (table compte_rendu). */
  if (action === "acte_comptes_rendus") {
    if (!qui.numero && !qui.admin) return { statut: 200, corps: { comptes: [] } };
    let l = [];
    try { l = await sql`SELECT id, personne, dossier, debut, maj, consolide, length(texte) AS taille FROM compte_rendu
      WHERE (${!!qui.admin}::boolean OR personne_id = ${Number(qui.numero) || 0}) ORDER BY maj DESC LIMIT 100`; }
    catch (e) { if (!/compte_rendu/.test(String(e.message))) throw e; }
    const verses = new Set((a.negocie?.commente_lus || []).map(Number));
    const cle = x => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const mots = cle((a.dossier_numero || "") + " " + a.dossier_intitule).split(" ").filter(m => m.length > 2);
    const score = d => { const k = " " + cle(d) + " "; return (a.dossier_numero && k.includes(" " + cle(a.dossier_numero) + " ") ? 10 : 0) + mots.filter(m => k.includes(" " + m + " ")).length; };
    const comptes = l.map(x => ({ id: Number(x.id), dossier: x.dossier, personne: x.personne, debut: x.debut, le: x.maj, consolide: !!x.consolide, taille: Number(x.taille) || 0, verse: verses.has(Number(x.id)), proche: score(x.dossier) }))
      .sort((p, q) => q.proche - p.proche);
    return { statut: 200, corps: { comptes } };
  }
  if (action === "acte_negocie" || action === "acte_negocie_suivi" || action === "acte_negocie_commente") {
    // 3.32 — instructions données dans SUIVI : lues par MONETA, seules les nouvelles sont analysées, puis marquées lues
    let texte = String(corps.texte ?? "").trim().slice(0, 20000), source = "oral_moneta", lues = [];
    if (action === "acte_negocie_suivi") {
      if (!a.suivi_id) return { statut: 400, erreur: { code: "suivi", message: "Cet acte n'est pas rattaché à un dossier de SUIVI." } };
      const r = await (_suiviNegocie || negocieSuivi)(a.suivi_id);
      if (r.erreur) return { statut: 502, erreur: { code: "suivi", message: r.erreur } };
      const dejaLues = new Set((a.negocie?.suivi_lues || []).map(Number));
      const nouv = r.notes.filter(n => !dejaLues.has(Number(n.id)));
      if (!nouv.length) return { statut: 400, erreur: { code: "vide", message: "Aucune nouvelle instruction dans SUIVI." } };
      texte = nouv.map(n => `(${n.date_evt}) ${n.texte}`).join("\n").slice(0, 20000); source = "oral_suivi"; lues = nouv.map(n => Number(n.id));
    }
    let cr = null;
    if (action === "acte_negocie_commente") {
      let l = [];
      try { l = await sql`SELECT id, personne_id, dossier, debut, texte FROM compte_rendu WHERE id = ${Number(corps.cr_id) || 0}`; }
      catch (e) { if (!/compte_rendu/.test(String(e.message))) throw e; }
      if (!l.length || (!qui.admin && Number(l[0].personne_id) !== Number(qui.numero))) return { statut: 404, erreur: { code: "cr", message: "Ce compte rendu n'est pas à votre disposition : seul celui qui a tenu le rendez-vous le verse." } };
      if ((a.negocie?.commente_lus || []).map(Number).includes(Number(l[0].id))) return { statut: 400, erreur: { code: "deja", message: "Ce compte rendu est déjà versé dans le négocié de cet acte." } };
      cr = { id: Number(l[0].id), dossier: l[0].dossier, debut: l[0].debut };
      texte = String(l[0].texte || "").slice(0, 60000); source = "commente";
    }
    if (texte.length < 15) return { statut: 400, erreur: { code: "texte", message: "Dictée trop courte : dites ce qui a été négocié (prix, durée, conditions…)." } };
    const champs = [...new Set((Array.isArray(corps.champs) ? corps.champs : []).map(c => t(c, 82)).filter(c => /^\[[^\]\n]{1,80}\]$/.test(c)))].slice(0, 300);
    const rubriques = (Array.isArray(corps.rubriques) ? corps.rubriques : []).slice(0, 120).map(r => ({ id: t(r.id, 40), titre: t(r.titre, 160),
      options: (Array.isArray(r.options) ? r.options : []).slice(0, 8).map(o => ({ id: t(o.id, 40), etoile: !!o.etoile, extrait: t(o.extrait, 300) })).filter(o => o.id) }))
      .filter(r => r.id && r.options.length > 1);
    let an;
    try { an = await (_analyse || analyserNegocie)({ texte, champs, rubriques, type: a.type, nature: source === "commente" ? "commente" : "dictee" }); }
    catch (e) { return { statut: e.code === "cle" ? 503 : 502, erreur: { code: e.code || "negocie", message: "Analyse du négocié en échec : " + (e.message || e) } }; }
    const extraits = {}; an.valeurs.forEach(v => extraits[v.champ] = v.extrait); an.choix.forEach(c => extraits[c.rubrique] = c.extrait);
    const neg = a.negocie && typeof a.negocie === "object" ? a.negocie : {};
    if (cr) Object.keys(extraits).forEach(k => delete extraits[k]);   // jamais de citation de la transcription
    const entree = { source, le: new Date().toISOString(), par, texte: cr ? `Compte rendu COMMENTE du ${String(cr.debut instanceof Date ? cr.debut.toISOString() : cr.debut).slice(0, 10).split("-").reverse().join("/")} — ${cr.dossier} (transcription non reprise)` : texte,
      valeurs: an.valeurs.map(({ champ, valeur }) => ({ champ, valeur })), choix: an.choix.map(({ rubrique, clause }) => ({ rubrique, clause })), questions: an.questions, extraits, cout: an.cout || 0 };
    const suite = { ...neg, entrees: (Array.isArray(neg.entrees) ? neg.entrees : []).concat([entree]).slice(-60),
      suivi_lues: [...new Set((Array.isArray(neg.suivi_lues) ? neg.suivi_lues : []).concat(lues))].slice(-500),
      commente_lus: [...new Set((Array.isArray(neg.commente_lus) ? neg.commente_lus : []).concat(cr ? [cr.id] : []))].slice(-200) };
    await sql`UPDATE moneta_acte SET negocie = ${JSON.stringify(suite)}::jsonb, maj_le = now() WHERE id = ${a.id}`;
    const etat = etatNegocie(suite); if (a.suivi_id) etat.suivi = { nouvelles: [] };
    return { statut: 200, corps: { negocie: etat, analyse: { valeurs: an.valeurs.length, choix: an.choix.length, questions: an.questions.length, cout: an.cout || 0 } } };
  }
  /* 3.31 — QUESTION SUR UNE CONTRADICTION (arbitrages de JFD du 18/12) : le collaborateur tranche lui-même, ou l'envoie au
     notaire du dossier ; une question envoyée ne se tranche plus que par le notaire (ou l'administrateur général). */
  if (action === "acte_negocie_au_notaire" || action === "acte_negocie_trancher") {
    const neg = a.negocie && typeof a.negocie === "object" ? a.negocie : {}, etat = etatNegocie(neg), cle = t(corps.cle, 120);
    const c = etat.contradictions.find(x => x.cle === cle);
    if (!c) return { statut: 400, erreur: { code: "question", message: "Ce point n'est plus en désaccord : rien à trancher." } };
    const qn = Array.isArray(neg.questions_notaire) ? neg.questions_notaire : [];
    if (action === "acte_negocie_au_notaire") {
      if (c.au_notaire) return { statut: 400, erreur: { code: "deja", message: "Cette question est déjà chez le notaire." } };
      if (!(a.membres || []).some(m => m.role === "notaire")) return { statut: 400, erreur: { code: "notaire", message: "Aucun notaire n'est indiqué pour ce dossier." } };
      const q = { id: (qn.reduce((m, x) => Math.max(m, x.id || 0), 0) + 1), cle, envoyee_le: new Date().toISOString(), envoyee_par: par, note: t(corps.note, 500), statut: "attente" };
      const suite = { ...neg, questions_notaire: qn.concat([q]).slice(-100) };
      await sql`UPDATE moneta_acte SET negocie = ${JSON.stringify(suite)}::jsonb, maj_le = now() WHERE id = ${a.id}`;
      return { statut: 200, corps: { negocie: etatNegocie(suite) } };
    }
    if (c.au_notaire && !estNotaire(a, qui)) return { statut: 403, erreur: { code: "notaire", message: "Cette question a été envoyée au notaire : lui seul la tranche." } };
    const valeur = t(corps.valeur, 500);
    if (!valeur) return { statut: 400, erreur: { code: "valeur", message: "Choisissez une réponse." } };
    const le = new Date().toISOString();
    const entree = { source: "tranche", le, par, ...(c.nature === "rubrique" ? { valeurs: [], choix: [{ rubrique: cle, clause: valeur }] } : { valeurs: [{ champ: cle, valeur }], choix: [] }) };
    const suite = { ...neg, entrees: (Array.isArray(neg.entrees) ? neg.entrees : []).concat([entree]).slice(-60),
      questions_notaire: qn.map(x => x.cle === cle && x.statut === "attente" ? { ...x, statut: "tranchee", reponse: valeur, tranchee_le: le, tranchee_par: par } : x) };
    await sql`UPDATE moneta_acte SET negocie = ${JSON.stringify(suite)}::jsonb, maj_le = now() WHERE id = ${a.id}`;
    return { statut: 200, corps: { negocie: etatNegocie(suite) } };
  }
  if (action === "acte_negocie_repondre") {   // réponses aux questions (source « réponse ») et questions écartées
    const neg = a.negocie && typeof a.negocie === "object" ? a.negocie : {};
    const rep = (Array.isArray(corps.reponses) ? corps.reponses : []).slice(0, 60).map(r => ({ cle: t(r.cle, 120), valeur: t(r.valeur, 500) })).filter(r => r.cle && r.valeur);
    const valeurs = rep.filter(r => r.cle.startsWith("[")).map(r => ({ champ: r.cle, valeur: r.valeur }));
    const choix = rep.filter(r => !r.cle.startsWith("[")).map(r => ({ rubrique: r.cle, clause: r.valeur }));
    const ecartees = [...new Set((Array.isArray(neg.ecartees) ? neg.ecartees : []).concat((Array.isArray(corps.ecarter) ? corps.ecarter : []).map(x => t(x, 120)).filter(Boolean)))].slice(-300);
    if (!valeurs.length && !choix.length && ecartees.length === (neg.ecartees || []).length) return { statut: 400, erreur: { code: "vide", message: "Aucune réponse à enregistrer." } };
    let entrees = Array.isArray(neg.entrees) ? neg.entrees : [];
    if (valeurs.length || choix.length) entrees = entrees.concat([{ source: "reponse", le: new Date().toISOString(), par, valeurs, choix }]).slice(-60);
    const suite = { ...neg, entrees, ecartees };
    await sql`UPDATE moneta_acte SET negocie = ${JSON.stringify(suite)}::jsonb, maj_le = now() WHERE id = ${a.id}`;
    return { statut: 200, corps: { negocie: etatNegocie(suite) } };
  }
  if (action === "acte_corriger") {   // lot 5
    const texte = String(corps.texte ?? "").trim().slice(0, 20000), circ = t(corps.circonstances, 1500), rub = t(corps.rubrique, 40);
    if (!rub || !texte) return { statut: 400, erreur: { code: "texte", message: "Texte de la clause corrigée manquant." } };
    if (circ.length < 10) return { statut: 400, erreur: { code: "circonstances", message: "Indiquez les circonstances : pourquoi cette clause a dû être corrigée dans ce dossier." } };
    const [c] = await sql`INSERT INTO moneta_correction (acte_id, type, rubrique, rubrique_titre, clause_ref, texte, circonstances, dossier, par)
      VALUES (${a.id}, ${a.type}, ${rub}, ${t(corps.rubrique_titre, 200) || null}, ${t(corps.clause_ref, 40) || null}, ${texte}, ${circ},
        ${(a.dossier_numero ? a.dossier_numero + " — " : "") + a.dossier_intitule}, ${par}) RETURNING id, rubrique, texte, circonstances, par, le, statut`;
    return { statut: 200, corps: { correction: c } };
  }
  if (action === "acte_decider") {   // lot 2 — le notaire du dossier (ou l'administrateur général)
    if (!estNotaire(a, qui)) return { statut: 403, erreur: { code: "notaire", message: "Seul le notaire du dossier accepte ou refuse une demande d'accès." } };
    const dem = Array.isArray(a.demandes) ? a.demandes : [], i = Number(corps.index);
    if (!dem[i] || dem[i].statut !== "attente") return { statut: 400, erreur: { code: "demande", message: "Demande introuvable ou déjà traitée." } };
    const oui = corps.decision === "accepter";
    dem[i] = { ...dem[i], statut: oui ? "acceptee" : "refusee", decide_le: new Date().toISOString(), decide_par: par };
    let membres = Array.isArray(a.membres) ? a.membres : [];
    if (oui && !membres.some(m => cleNom(m.prenom, m.nom) === cleNom(dem[i].prenom, dem[i].nom)))
      membres = membres.concat([{ prenom: dem[i].prenom, nom: dem[i].nom, adresse: "", role: "renfort" }]);
    await sql`UPDATE moneta_acte SET demandes = ${JSON.stringify(dem)}::jsonb, membres = ${JSON.stringify(membres)}::jsonb, maj_le = now() WHERE id = ${a.id}`;
    const v = vue(await charger(a.id), qui); v.demandes = dem;
    return { statut: 200, corps: { acte: v } };
  }
  if (action === "acte_choix") {
    const choix = corps.choix && typeof corps.choix === "object" ? corps.choix : {};
    const json = JSON.stringify(choix);
    if (json.length > 200000) return { statut: 413, erreur: { code: "taille", message: "Choix trop volumineux." } };
    await sql`UPDATE moneta_acte SET choix = ${json}::jsonb, maj_le = now() WHERE id = ${a.id}`;
    return { statut: 200, corps: { ok: true } };
  }
  if (action === "acte_version") {
    const versions = Array.isArray(a.versions) ? a.versions : [];
    const v = { numero: versions.length + 1, le: new Date().toISOString(), par, destinataires: t(corps.destinataires, 500), note: t(corps.note, 300) };
    const premier = !a.premier_envoi_le && corps.envoye !== false;
    const rel = nouveauReleve(corps.texte, par, v.numero, "version");   // 3.36 — repère de relecture
    await sql`UPDATE moneta_acte SET versions = ${JSON.stringify(versions.concat([v]))}::jsonb, maj_le = now(),
      premier_envoi_le = CASE WHEN ${premier} THEN now() ELSE premier_envoi_le END WHERE id = ${a.id}`;
    if (rel && !rel.trop) await garderReleve(sql, a.id, rel);
    return { statut: 200, corps: { version: v, acte: vue(await charger(a.id), qui) } };
  }
  if (action === "acte_preemption") {   // 3.40 — déclarations de préemption et date de vente prévue
    const dateOk = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : null);
    const lignes = (Array.isArray(corps.lignes) ? corps.lignes : []).slice(0, 10).map(x => ({ type: TYPES_PREEMPTION[x.type] ? x.type : "autre",
      libelle: t(x.libelle, 120), recue_le: dateOk(x.recue_le), suspendu_le: dateOk(x.suspendu_le), repris_le: dateOk(x.repris_le) }));
    const p = { lignes, vente_prevue: dateOk(corps.vente_prevue), maj_le: new Date().toISOString(), par };
    await sql`UPDATE moneta_acte SET preemption = ${JSON.stringify(p)}::jsonb, maj_le = now() WHERE id = ${a.id}`;
    return { statut: 200, corps: { preemption: etatPreemption(p) } };
  }
  if (action === "acte_relu") {   // 3.36 — « Marquer comme relu » : le projet du moment devient le repère
    const rel = nouveauReleve(corps.texte, par, null, "relu");
    if (!rel) return { statut: 400, erreur: { code: "texte", message: "Projet vide : rien à marquer comme relu." } };
    if (rel.trop) return { statut: 413, erreur: { code: "taille", message: "Projet trop long pour être gardé comme repère de relecture." } };
    await garderReleve(sql, a.id, rel); await sql`UPDATE moneta_acte SET maj_le = now() WHERE id = ${a.id}`;
    return { statut: 200, corps: { acte: vue(await charger(a.id), qui) } };
  }
  if (action === "acte_releve") {   // 3.36 — texte du dernier repère, pour la comparaison
    const [r] = a.releve ? await sql`SELECT texte FROM moneta_releve WHERE acte_id = ${a.id}` : [];
    return { statut: 200, corps: { releve: r ? { ...metaReleve(a.releve), texte: r.texte } : null } };
  }
  if (action === "acte_signee") {   // lot 3
    const signee_le = dateIso(corps.signee_le);
    if (!signee_le) return { statut: 400, erreur: { code: "date", message: "Indiquez la date de signature de la promesse." } };
    const echeances = (Array.isArray(corps.echeances) ? corps.echeances : []).slice(0, 8)
      .map(x => ({ libelle: t(x.libelle, 200), date: dateIso(x.date) })).filter(x => x.libelle && x.date);
    const sig = { signee_le, echeances, declaree_le: new Date().toISOString(), par };
    let suivi = { sans_dossier: true };
    if (a.suivi_id) suivi = await envoyerASuivi({ dossier_id: a.suivi_id, signee_le, echeances, par });
    sig.suivi = suivi.inscrites ? { inscrites: suivi.inscrites.length, doublons: (suivi.doublons || []).length, le: new Date().toISOString() } : { echec: true };
    await sql`UPDATE moneta_acte SET signature = ${JSON.stringify(sig)}::jsonb, maj_le = now() WHERE id = ${a.id}`;
    return { statut: 200, corps: { suivi, acte: vue(await charger(a.id), qui) } };
  }
  if (action === "acte_retour") {   // lot 4 — projet renvoyé par le confrère : version lue dans le Word, marques de révision
    const versions = Array.isArray(a.versions) ? a.versions : [], derniere = versions.length ? versions[versions.length - 1] : null;
    const lue = Number.isInteger(corps.version_lue) ? corps.version_lue : null, acteLu = Number(corps.acte_lu) || null;
    const m = corps.modifs || {}, n = k => Math.max(0, Math.min(100000, Number(m[k]) || 0));
    const modifs = { ajouts: n("ajouts"), suppressions: n("suppressions"), deplacements: n("deplacements"), commentaires: n("commentaires") };
    let constat;
    if (acteLu && acteLu !== a.id) constat = "autre_acte";
    else if (corps.brouillon) constat = "brouillon";
    else if (lue === null) constat = "non_reconnue";
    else if (derniere && lue < derniere.numero) constat = "ancienne";
    else constat = "a_jour";
    const r = { le: new Date().toISOString(), par, fichier: t(corps.fichier, 160), version_lue: lue, derniere: derniere ? derniere.numero : null,
      derniere_le: derniere ? derniere.le : null, constat, modifs };
    const retours = (Array.isArray(a.retours) ? a.retours : []).concat([r]).slice(-50);
    await sql`UPDATE moneta_acte SET retours = ${JSON.stringify(retours)}::jsonb, maj_le = now() WHERE id = ${a.id}`;
    return { statut: 200, corps: { retour: r, acte: vue(await charger(a.id), qui) } };
  }
  /* 3.34 — ANNEXES (arbitrages de JFD du 18/12) : la liste numérotée est gardée avec l'acte (libellé, clause d'origine,
     nom et taille de la pièce) ; les pièces elles-mêmes restent sur le poste et partent dans le dossier téléchargé. */
  if (action === "acte_annexes") {
    const l = (Array.isArray(corps.annexes) ? corps.annexes : []).slice(0, 200).map(x => ({ cle: t(x.cle, 80), libelle: t(x.libelle, 200), rubrique: t(x.rubrique, 40) || null,
      manuelle: !!x.manuelle, fichier: x.fichier ? { nom: t(x.fichier.nom, 160), taille: Math.max(0, Math.min(2e9, Number(x.fichier.taille) || 0)) } : null,
      etabli_le: dateIso(x.etabli_le), resultat: ["negatif", "positif"].includes(x.resultat) ? x.resultat : null, classe: /^[A-G]$/.test(x.classe || "") ? x.classe : null })).filter(x => x.cle);   // 3.43 — date d'établissement de la pièce
    await sql`UPDATE moneta_acte SET annexes = ${JSON.stringify(l)}::jsonb, maj_le = now() WHERE id = ${a.id}`;
    return { statut: 200, corps: { annexes: l } };
  }
  /* 3.43 (21/12/2026) — PARTIES ET DATES DE NAISSANCE : pour l'alerte de capacité (règle de l'étude, 80 / 85 ans) et la
     répartition du prix d'un bien démembré (barème de l'art. 669 CGI). Gardées avec l'acte, comme le reste du dossier. */
  if (action === "acte_parties") {
    const l = (Array.isArray(corps.parties) ? corps.parties : []).slice(0, 20).map(x => ({ nom: t(x.nom, 120), naissance: dateIso(x.naissance),
      qualite: t(x.qualite, 40), usufruitier: !!x.usufruitier, statut: t(x.statut, 40), residence: t(x.residence, 40), pret: dateIso(x.pret) })).filter(x => x.nom || x.naissance);
    await sql`UPDATE moneta_acte SET parties = ${JSON.stringify(l)}::jsonb, maj_le = now() WHERE id = ${a.id}`;
    return { statut: 200, corps: { parties: l } };
  }
  /* 3.49 (21/12/2026, arbitrages de JFD du 21/12) — OUVERTURE DU DOSSIER : qui est notaire du vendeur, date du mail d'ouverture
     au confrère, réception de l'état hypothécaire et des pièces de copropriété, et les cinq éléments de contexte. */
  if (action === "acte_dossier") {
    const x = corps.dossier && typeof corps.dossier === "object" ? corps.dossier : {}, cx = x.contexte && typeof x.contexte === "object" ? x.contexte : {};
    const parmi = (v, l) => l.includes(v) ? v : null, hier = v => { const d = dateIso(v); return d && d <= new Date(Date.now() + 864e5).toISOString().slice(0, 10) ? d : null; };
    const contexte = {}; for (const [k, l] of Object.entries(CONTEXTES)) { const v = parmi(cx[k], l); if (v) contexte[k] = v; }
    const d = { cote: parmi(x.cote, ["vendeur", "confrere"]), mail_ouverture: hier(x.mail_ouverture), etat_hypothecaire: hier(x.etat_hypothecaire), copro: hier(x.copro), contexte,
      maj: { le: new Date().toISOString(), par: [qui.personne?.prenom, qui.personne?.nom].filter(Boolean).join(" ") || null } };
    await sql`UPDATE moneta_acte SET dossier = ${JSON.stringify(d)}::jsonb, maj_le = now() WHERE id = ${a.id}`;
    return { statut: 200, corps: { dossier: d } };
  }
  /* 3.35 — RELECTURE DE COHÉRENCE par Claude (arbitrage de JFD du 18/12) : le texte du projet est relu ; la relecture est
     gardée avec l'empreinte du texte, pour ne pas la refaire (ni la payer) tant que le projet n'a pas changé. */
  if (action === "acte_coherence") {
    const texte = String(corps.texte ?? "").slice(0, 150000), empreinte = t(corps.empreinte, 80);
    if (texte.trim().length < 200) return { statut: 400, erreur: { code: "texte", message: "Projet trop court pour une relecture." } };
    if (!corps.forcer && a.coherence?.empreinte && a.coherence.empreinte === empreinte) return { statut: 200, corps: { coherence: a.coherence, deja: true } };
    let r;
    try { r = await (_relire || relireCoherence)({ texte, type: a.type }); }
    catch (e) { return { statut: e.code === "cle" ? 503 : 502, erreur: { code: e.code || "coherence", message: "Relecture de cohérence en échec : " + (e.message || e) } }; }
    const c = { le: new Date().toISOString(), par, empreinte, points: r.points, cout: r.cout || 0, moment: t(corps.moment, 20) || "assemblage" };
    await sql`UPDATE moneta_acte SET coherence = ${JSON.stringify(c)}::jsonb, maj_le = now() WHERE id = ${a.id}`;
    return { statut: 200, corps: { coherence: c } };
  }
  if (action === "acte_clore") {
    await sql`UPDATE moneta_acte SET clos_le = now(), maj_le = now() WHERE id = ${a.id}`;
    return { statut: 200, corps: { ok: true } };
  }
  return { statut: 400, erreur: { code: "action", message: "Action inconnue." } };
}
