// MONETA — api/_preemption.js — DÉLAI DE RÉPONSE AUX DÉCLARATIONS DE PRÉEMPTION (3.40, 20/12/2026 ; arbitrage de JFD du 18/12 :
// « MONETA calcule la date d'expiration du délai de réponse à la DIA et ALERTE si la date de vente prévue tombe avant —
// décaler la date ou relancer la mairie »). Règles vérifiées le 20/12/2026 :
//   - droit de préemption urbain (C. urb., art. L. 213-2) : deux mois à compter de la réception de la DIA ; une demande unique
//     de documents ou une demande de visite SUSPEND le délai, qui REPREND à la réception des documents, à la visite ou au refus
//     de visite ; si le délai restant est inférieur à un mois, le titulaire dispose d'un mois ;
//   - SAFER (C. rur., L. 143-8 et L. 412-8) : deux mois à compter de la réception de la notification ; la suspension (visite)
//     n'est pas calculée ici : elle est signalée pour un calcul à la main.
// Convention : délai de mois à mois, de quantième à quantième (reçue le 10 janvier → expire le 10 mars à minuit) ; quantième
// absent (31) → dernier jour du mois ; la vente est possible à partir du lendemain de l'expiration, sauf renonciation expresse.
export const VERSION_PREEMPTION = "1.0";
export const TYPES_PREEMPTION = { dpu: "Droit de préemption urbain (mairie)", safer: "SAFER", autre: "Autre droit (délai de deux mois)" };
const jour = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || "")); if (!m) return null; const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return d.getUTCMonth() === +m[2] - 1 ? d : null; };
const iso = d => d.toISOString().slice(0, 10);
const fr = s => String(s).split("-").reverse().join("/");
export function ajouterMois(s, n) {
  const d = typeof s === "string" ? jour(s) : s; if (!d) return null;
  const a = d.getUTCFullYear(), m = d.getUTCMonth() + n, q = d.getUTCDate();
  const dernier = new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(a, m, Math.min(q, dernier)));
}
const plusJours = (d, n) => new Date(d.getTime() + n * 86400000);
const ecartJours = (a, b) => Math.round((a - b) / 86400000);
export function calculer(l) {
  const r = { type: TYPES_PREEMPTION[l.type] ? l.type : "autre", recue_le: l.recue_le || null, suspendu_le: l.suspendu_le || null, repris_le: l.repris_le || null, libelle: String(l.libelle || "").slice(0, 120) };
  const recue = jour(r.recue_le);
  if (!recue) return { ...r, etat: "incomplet", note: "Date de réception de la déclaration à indiquer." };
  let exp = ajouterMois(recue, 2), note = "";
  if (r.suspendu_le) {
    const susp = jour(r.suspendu_le);
    if (!susp || susp < recue || susp > exp) return { ...r, etat: "incomplet", note: "Date de suspension incohérente (elle doit se situer dans le délai de deux mois)." };
    if (r.type !== "dpu") return { ...r, etat: "a_la_main", expire_initial: iso(exp), note: "Délai suspendu : pour ce droit, la reprise se calcule à la main." };
    const rep = jour(r.repris_le);
    if (!rep) return { ...r, etat: "suspendu", expire_initial: iso(exp), note: "Délai suspendu (demande de documents ou de visite) : indiquer la date de reprise (documents reçus, visite faite ou refusée)." };
    if (rep < susp) return { ...r, etat: "incomplet", note: "La reprise ne peut précéder la suspension." };
    const restant = ecartJours(exp, susp), parReste = plusJours(rep, restant), unMois = ajouterMois(rep, 1);
    exp = parReste < unMois ? unMois : parReste;
    note = parReste < unMois ? "Délai restant inférieur à un mois à la reprise : un mois à compter de la reprise (art. L. 213-2)." : `Délai suspendu du ${fr(r.suspendu_le)} au ${fr(r.repris_le)} (${restant} jours restaient).`;
  }
  return { ...r, etat: "calcule", expire_le: iso(exp), vente_possible_le: iso(plusJours(exp, 1)), note };
}
export function etatPreemption(p) {
  const lignes = (Array.isArray(p?.lignes) ? p.lignes : []).map(calculer), vente = jour(p?.vente_prevue) ? p.vente_prevue : null;
  const alertes = [];
  for (const x of lignes) {
    const nom = x.libelle || TYPES_PREEMPTION[x.type];
    if (x.etat === "suspendu" || x.etat === "a_la_main") alertes.push({ niveau: "a_verifier", texte: `${nom} : ${x.note}` });
    else if (x.etat === "incomplet") alertes.push({ niveau: "a_verifier", texte: `${nom} : ${x.note}` });
    else if (vente && vente <= x.expire_le) alertes.push({ niveau: "bloquant", texte: `${nom} : la vente prévue le ${fr(vente)} tombe avant l'expiration du délai de réponse (${fr(x.expire_le)} à minuit). Décaler la date (vente possible à partir du ${fr(x.vente_possible_le)}) ou relancer pour obtenir une renonciation expresse.` });
  }
  if (lignes.length && !vente) alertes.push({ niveau: "a_verifier", texte: "Date de vente prévue à indiquer pour contrôler les délais de préemption." });
  return { lignes, vente_prevue: vente, alertes, version: VERSION_PREEMPTION };
}
