/* MONETA — calculs de la donation (bloc A, 20/12/2026), version 1.
   Chiffres validés par JFD le 20/12/2026 à 17 h 44 (« part comme ça et on complétera ensuite au besoin »),
   vérifiés sur impots.gouv.fr et au Bofip :
   - abattement de 100 000 € par parent et par enfant, renouvelé tous les 15 ans (CGI, art. 779 I) ;
   - rappel fiscal des donations de moins de 15 ans entre les mêmes personnes, à leur valeur au jour de la donation
     (CGI, art. 784) : l'abattement déjà consommé est déduit et les tranches déjà utilisées sont tenues pour consommées ;
   - barème en ligne directe (CGI, art. 777, tableau I) : 5 %, 10 %, 15 %, 20 %, 30 %, 40 %, 45 % ;
   - valeur de l'usufruit et de la nue-propriété selon l'âge de l'usufruitier au jour de la donation (CGI, art. 669 I).
   Arbitrages de JFD (18-20/12/2026) : abattement consommé, rappel fiscal, usufruit, droits enfant par enfant et soulte
   calculés SEULS et mis DANS L'ACTE en couleur (vérifiés à la relecture) ; donataire mineur et famille recomposée
   REPÉRÉS et signalés ; donations antérieures repérées → QUESTION sur leur réincorporation dans le partage.
   HORS VERSION 1 (signalé, pas calculé) : enfant handicapé, petits-enfants, exonérations de dons de sommes d'argent,
   fiscalité propre de la soulte, coût total de l'acte (COUNTDOWN). */
(function (racine) {
  'use strict';

  var ABATTEMENT_ENFANT = 100000, RAPPEL_ANS = 15, MAJORITE = 18;
  var BAREME_LIGNE_DIRECTE = [ // [plafond de la tranche, taux]
    [8072, 0.05], [12109, 0.10], [15932, 0.15], [552324, 0.20], [902838, 0.30], [1805677, 0.40], [Infinity, 0.45]
  ];
  var BAREME_669 = [ // [âge maximal exclu (« moins de … ans révolus »), part de l'usufruit]
    [21, 0.9], [31, 0.8], [41, 0.7], [51, 0.6], [61, 0.5], [71, 0.4], [81, 0.3], [91, 0.2], [Infinity, 0.1]
  ];

  function arrondi(x) { return Math.round(x); }
  function age(naissance, le) {
    if (!naissance || !le) return null;
    var n = naissance.split('-').map(Number), d = le.split('-').map(Number);
    var a = d[0] - n[0];
    if (d[1] < n[1] || (d[1] === n[1] && d[2] < n[2])) a--;
    return a;
  }
  function anneesAvant(le, n) { var p = le.split('-'); return (+p[0] - n) + '-' + p[1] + '-' + p[2]; }
  function fr(s) { return s ? s.split('-').reverse().join('/') : ''; }
  function euros(x) { return Math.round(x).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ') + ' €'; }
  function pct(x) { return Math.round(x * 100) + ' %'; }

  function partUsufruit(ageUsufruitier) {
    for (var i = 0; i < BAREME_669.length; i++) if (ageUsufruitier < BAREME_669[i][0]) return BAREME_669[i][1];
    return 0.1;
  }
  /* droits sur une part taxable, au barème en ligne directe */
  function bareme(taxable) {
    var droits = 0, bas = 0;
    for (var i = 0; i < BAREME_LIGNE_DIRECTE.length && taxable > bas; i++) {
      var haut = BAREME_LIGNE_DIRECTE[i][0];
      droits += (Math.min(taxable, haut) - bas) * BAREME_LIGNE_DIRECTE[i][1];
      bas = haut;
    }
    return droits;
  }
  /* droits d'une nouvelle donation entre un parent et un enfant, compte tenu du rappel fiscal */
  function droitsCouple(base, rappel) {
    var abatRestant = Math.max(0, ABATTEMENT_ENFANT - rappel);
    var dejaTaxe = Math.max(0, rappel - ABATTEMENT_ENFANT);           // tranches déjà consommées
    var taxable = Math.max(0, base - abatRestant);
    var droits = bareme(dejaTaxe + taxable) - bareme(dejaTaxe);
    return { base: base, rappel: rappel, abattement_restant: abatRestant, abattement_utilise: Math.min(base, abatRestant),
      tranches_consommees: dejaTaxe, taxable: taxable, droits: arrondi(droits) };
  }

  /* Calcul complet.
     d = { type: 'partage'|'simple', date_acte, donateurs: [{nom, naissance, usufruit}],
           biens: [{libelle, valeur, parts: [quote-part de chaque donateur]}],
           enfants: [{nom, naissance, parents: [indices des donateurs dont il est l'enfant], lot (valeur en pleine propriété attribuée)}],
           anterieures: [{donateur, enfant, date, valeur, libelle}] } */
  function calculer(d) {
    var alertes = [], questions = [], erreurs = [];
    var nD = d.donateurs.length, nE = d.enfants.length;
    if (!d.date_acte) erreurs.push('Date de l’acte manquante.');
    if (!nD) erreurs.push('Aucun donateur.');
    if (!nE) erreurs.push('Aucun enfant donataire.');
    if (erreurs.length) return { erreurs: erreurs };

    // masse : part de chaque donateur dans la valeur en pleine propriété
    var masse = 0, masseDonateur = d.donateurs.map(function () { return 0; });
    d.biens.forEach(function (b) {
      var v = +b.valeur || 0, parts = b.parts && b.parts.length ? b.parts : d.donateurs.map(function () { return 1 / nD; });
      var tot = parts.reduce(function (s, x) { return s + (+x || 0); }, 0) || 1;
      masse += v;
      parts.forEach(function (p, i) { masseDonateur[i] += v * (+p || 0) / tot; });
    });
    var proportions = masseDonateur.map(function (m) { return masse ? m / masse : 1 / nD; });

    // donateurs : âge et barème de l'usufruit
    var donateurs = d.donateurs.map(function (x, i) {
      var a = age(x.naissance, d.date_acte);
      if (x.usufruit && a === null) erreurs.push('Date de naissance de ' + (x.nom || 'donateur ' + (i + 1)) + ' manquante : nécessaire pour évaluer l’usufruit.');
      var u = x.usufruit && a !== null ? partUsufruit(a) : 0;
      return { nom: x.nom || 'Donateur ' + (i + 1), age: a, usufruit: !!x.usufruit, part_usufruit: u, part_np: x.usufruit ? 1 - u : 1, masse: masseDonateur[i] };
    });
    if (erreurs.length) return { erreurs: erreurs };

    // soulte (donation-partage) : parts égales par défaut
    var partEgale = nE ? masse / nE : 0;
    var totalLots = d.enfants.reduce(function (s, e) { return s + (+e.lot || 0); }, 0);
    if (d.type === 'partage' && Math.abs(totalLots - masse) > 1) alertes.push('La somme des lots (' + euros(totalLots) + ') ne correspond pas à la masse donnée (' + euros(masse) + ') : à vérifier.');

    // rappel fiscal
    var limite = anneesAvant(d.date_acte, RAPPEL_ANS);
    var anterieures = (d.anterieures || []).map(function (a) {
      var retenue = !!a.date && a.date > limite && a.date <= d.date_acte;
      return { donateur: +a.donateur, enfant: +a.enfant, date: a.date, valeur: +a.valeur || 0, libelle: a.libelle || '', retenue: retenue };
    });

    var enfants = d.enfants.map(function (e, j) {
      var parents = e.parents && e.parents.length ? e.parents.map(Number) : d.donateurs.map(function (_, i) { return i; });
      var lot = d.type === 'partage' ? (+e.lot || 0) : (+e.lot || 0);
      var soulte = d.type === 'partage' ? lot - partEgale : 0;      // > 0 : il la doit ; < 0 : il la reçoit
      var net = d.type === 'partage' ? partEgale : lot;               // part reçue à titre gratuit, en pleine propriété
      var aE = age(e.naissance, d.date_acte);
      if (aE !== null && aE < MAJORITE) alertes.push((e.nom || 'Enfant ' + (j + 1)) + ' est MINEUR (' + aE + ' ans au jour de l’acte) : prévoir qui accepte la donation pour cet enfant (parents ou administrateur) et la clause correspondante.');
      if (nD > 1 && parents.length < nD) alertes.push('FAMILLE RECOMPOSÉE : ' + (e.nom || 'Enfant ' + (j + 1)) + ' n’est l’enfant que de ' + parents.map(function (i) { return donateurs[i].nom; }).join(' et ') + ' : il ne peut recevoir que de ce parent ; répartition et rédaction à revoir.');
      // ce qu'il reçoit de chacun de ses parents donateurs, au prorata de leur part dans la masse
      var propParents = parents.reduce(function (s, i) { return s + proportions[i]; }, 0) || 1;
      var couples = parents.map(function (i) {
        var recuPP = net * proportions[i] / propParents;
        var base = recuPP * donateurs[i].part_np;
        var rappel = anterieures.filter(function (a) { return a.retenue && a.donateur === i && a.enfant === j; }).reduce(function (s, a) { return s + a.valeur; }, 0);
        var c = droitsCouple(base, rappel);
        c.donateur = i; c.donateur_nom = donateurs[i].nom; c.recu_pp = recuPP;
        return c;
      });
      return { nom: e.nom || 'Enfant ' + (j + 1), age: aE, lot: lot, soulte: soulte, net: net, couples: couples,
        droits: couples.reduce(function (s, c) { return s + c.droits; }, 0) };
    });

    if (anterieures.some(function (a) { return a.retenue; }) && d.type === 'partage') questions.push('Des donations antérieures ont été repérées : faut-il les RÉINCORPORER dans la donation-partage ?');
    if (anterieures.some(function (a) { return !a.retenue; })) alertes.push('Donation(s) de plus de 15 ans écartée(s) du rappel fiscal : voir le détail.');

    return { erreurs: [], date_acte: d.date_acte, type: d.type, masse: masse, part_egale: partEgale, donateurs: donateurs, enfants: enfants,
      anterieures: anterieures, limite_rappel: limite, alertes: alertes, questions: questions,
      total_droits: enfants.reduce(function (s, e) { return s + e.droits; }, 0),
      hors_calcul: 'Non calculés dans cette version : abattement pour enfant handicapé, petits-enfants, exonérations de dons de sommes d’argent, fiscalité propre de la soulte, coût total de l’acte (COUNTDOWN).' };
  }

  /* Paragraphes à poser dans l'acte (montants en couleur, à vérifier à la relecture) */
  function texteActe(r) {
    var p = [];
    var usu = r.donateurs.filter(function (x) { return x.usufruit; });
    if (usu.length) {
      p.push({ titre: 'Évaluation de l’usufruit et de la nue-propriété', lignes: usu.map(function (x) {
        return 'Pour la perception des droits, l’usufruit réservé par ' + x.nom + ', âgé(e) de ' + x.age + ' ans au jour des présentes, est évalué à ' +
          '⟦' + pct(x.part_usufruit)+ '⟧ de la valeur en pleine propriété et la nue-propriété à ⟦' + pct(x.part_np)+ '⟧, conformément au barème de l’article 669 I du Code général des impôts.';
      }) });
    }
    var lignesRappel = [];
    r.enfants.forEach(function (e, j) {
      e.couples.forEach(function (c) {
        var ants = r.anterieures.filter(function (a) { return a.retenue && a.donateur === c.donateur && a.enfant === j; });
        if (ants.length) lignesRappel.push(c.donateur_nom + ' a consenti à ' + e.nom + ', depuis moins de quinze ans, ' + (ants.length > 1 ? 'les donations suivantes : ' : 'la donation suivante : ') +
          ants.map(function (a) { return (a.libelle ? a.libelle + ', ' : '') + 'le ' + fr(a.date) + ', pour une valeur de ⟦' + euros(a.valeur) + '⟧'; }).join(' ; ') +
          '. En application de l’article 784 du Code général des impôts, l’abattement restant disponible s’élève à ⟦' + euros(c.abattement_restant) + '⟧' +
          (c.tranches_consommees ? ' et les tranches du barème sont consommées à hauteur de ⟦' + euros(c.tranches_consommees) + '⟧' : '') + '.');
        else lignesRappel.push(c.donateur_nom + ' déclare n’avoir consenti à ' + e.nom + ' aucune donation depuis moins de quinze ans.');
      });
    });
    p.push({ titre: 'Rappel des donations antérieures', lignes: lignesRappel });
    p.push({ titre: 'Liquidation des droits', lignes: r.enfants.map(function (e) {
      return e.nom + ' : ' + e.couples.map(function (c) {
        return 'de ' + c.donateur_nom + ', base taxable ⟦' + euros(c.base)+ '⟧, abattement ⟦' + euros(c.abattement_utilise)+ '⟧, part taxable ⟦' + euros(c.taxable)+ '⟧, droits ⟦' + euros(c.droits) + '⟧';
      }).join(' ; ') + ' — total des droits : ⟦' + euros(e.droits)+ '⟧.';
    }).concat(['Total des droits de donation : ⟦' + euros(r.total_droits)+ '⟧.']) });
    if (r.type === 'partage' && r.enfants.some(function (e) { return Math.abs(e.soulte) >= 1; })) {
      p.push({ titre: 'Soulte', lignes: r.enfants.filter(function (e) { return Math.abs(e.soulte) >= 1; }).map(function (e) {
        return e.soulte > 0 ? e.nom + ', attributaire d’un lot de ⟦' + euros(e.lot)+ '⟧ excédant sa part de ⟦' + euros(r.part_egale)+ '⟧, sera débiteur d’une soulte de ⟦' + euros(e.soulte)+ '⟧.'
          : e.nom + ', attributaire d’un lot de ⟦' + euros(e.lot)+ '⟧ inférieur à sa part de ⟦' + euros(r.part_egale)+ '⟧, recevra une soulte de ⟦' + euros(-e.soulte)+ '⟧.';
      }) });
    }
    return p;
  }

  /* ---------- Écran de saisie (onglet « Donation » de MONETA) ---------- */
  var CLE = 'moneta.donation.saisie';
  function vide() {
    return { type: 'partage', date_acte: new Date().toISOString().slice(0, 10),
      donateurs: [{ nom: '', naissance: '', usufruit: false }], biens: [{ libelle: '', valeur: '', proprio: 'commun' }],
      enfants: [{ nom: '', naissance: '', lot: '', parents: 'tous' }, { nom: '', naissance: '', lot: '', parents: 'tous' }], anterieures: [] };
  }
  function lire() { try { var x = JSON.parse(localStorage.getItem(CLE)); return x && x.donateurs ? x : vide(); } catch (e) { return vide(); } }
  function garder(s) { try { localStorage.setItem(CLE, JSON.stringify(s)); } catch (e) {} }
  function h(tag, attrs, enfants) {
    var n = document.createElement(tag);
    for (var k in attrs || {}) {
      if (k === 'texte') n.textContent = attrs[k];
      else if (k === 'classe') n.className = attrs[k];
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] === true) n.setAttribute(k, '');
      else if (attrs[k] !== false && attrs[k] != null) n.setAttribute(k, attrs[k]);
    }
    (enfants || []).forEach(function (c) { if (c != null) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function marquer(t) {
    var frag = document.createDocumentFragment();
    String(t).split(/(⟦[^⟧]*⟧)/).forEach(function (m) {
      if (/^⟦/.test(m)) frag.appendChild(h('mark', { classe: 'don-calcule', texte: m.slice(1, -1) }));
      else if (m) frag.appendChild(document.createTextNode(m));
    });
    return frag;
  }
  function versDonnees(s) {
    var nD = s.donateurs.length;
    return { type: s.type, date_acte: s.date_acte,
      donateurs: s.donateurs.map(function (x) { return { nom: x.nom.trim(), naissance: x.naissance, usufruit: !!x.usufruit }; }),
      biens: s.biens.filter(function (b) { return +b.valeur > 0; }).map(function (b) {
        var parts = s.donateurs.map(function (_, i) { return b.proprio === 'commun' ? 1 : (+b.proprio === i ? 1 : 0); });
        return { libelle: b.libelle, valeur: +b.valeur, parts: parts };
      }),
      enfants: s.enfants.map(function (e) { return { nom: e.nom.trim(), naissance: e.naissance, lot: +e.lot || 0,
        parents: e.parents === 'tous' || nD < 2 ? null : [+e.parents] }; }),
      anterieures: s.anterieures.filter(function (a) { return +a.valeur > 0 && a.date; }).map(function (a) {
        return { donateur: +a.donateur, enfant: +a.enfant, date: a.date, valeur: +a.valeur, libelle: a.libelle }; }) };
  }

  function afficher(zone) {
    var s = lire();
    zone.textContent = '';
    function redessiner() { garder(s); afficher(zone); }
    function champ(obj, cle, attrs) {
      var i = h('input', attrs || {});
      if ((attrs || {}).type === 'checkbox') { i.checked = !!obj[cle]; i.addEventListener('change', function () { obj[cle] = i.checked; garder(s); }); }
      else { i.value = obj[cle] == null ? '' : obj[cle]; i.addEventListener('input', function () { obj[cle] = i.value; garder(s); }); }
      return i;
    }
    function choix(obj, cle, options, rafraichir) {
      var sel = h('select', {});
      options.forEach(function (o) { var op = h('option', { value: o[0], texte: o[1] }); if (String(obj[cle]) === String(o[0])) op.selected = true; sel.appendChild(op); });
      sel.addEventListener('change', function () { obj[cle] = sel.value; garder(s); if (rafraichir) redessiner(); });
      return sel;
    }
    function nomD(i) { return (s.donateurs[i] && s.donateurs[i].nom) || 'Donateur ' + (i + 1); }
    function nomE(j) { return (s.enfants[j] && s.enfants[j].nom) || 'Enfant ' + (j + 1); }
    function bloc(titre, aide, contenu, ajouter) {
      return h('section', { classe: 'don-bloc' }, [h('h3', { texte: titre }), aide ? h('p', { classe: 'don-aide', texte: aide }) : null]
        .concat(contenu).concat(ajouter ? [h('button', { classe: 'bouton secondaire don-petit', texte: ajouter[0], onclick: ajouter[1] })] : []));
    }
    function retirer(liste, i) { return h('button', { classe: 'don-retirer', title: 'Retirer', 'aria-label': 'Retirer la ligne', texte: '×', onclick: function () { liste.splice(i, 1); redessiner(); } }); }

    zone.appendChild(h('p', { classe: 'don-aide', texte: 'Calculs de la donation, version 1 : usufruit et nue-propriété (art. 669 CGI), rappel des donations de moins de 15 ans et abattement restant (art. 784 et 779), droits enfant par enfant (art. 777), soulte. Les montants calculés sont surlignés : ils partent dans l’acte en couleur et se vérifient à la relecture. Rien n’est envoyé : la saisie reste sur ce poste.' }));
    zone.appendChild(h('div', { classe: 'don-ligne' }, [
      h('label', {}, ['Acte ', choix(s, 'type', [['partage', 'Donation-partage'], ['simple', 'Donation simple']], true)]),
      h('label', {}, ['Date de l’acte ', champ(s, 'date_acte', { type: 'date' })])
    ]));

    var nD = s.donateurs.length;
    zone.appendChild(bloc('Donateurs', 'Date de naissance indispensable en cas de réserve d’usufruit.', s.donateurs.map(function (d, i) {
      return h('div', { classe: 'don-ligne' }, [champ(d, 'nom', { placeholder: 'Nom du donateur', 'aria-label': 'Nom du donateur' }),
        h('label', {}, ['né(e) le ', champ(d, 'naissance', { type: 'date' })]),
        h('label', {}, [champ(d, 'usufruit', { type: 'checkbox' }), ' se réserve l’usufruit']), nD > 1 ? retirer(s.donateurs, i) : null]);
    }), nD < 2 ? ['Ajouter le conjoint', function () { s.donateurs.push({ nom: '', naissance: '', usufruit: s.donateurs[0].usufruit }); redessiner(); }] : null));

    var props = [['commun', nD > 1 ? 'Commun (moitié chacun)' : 'Au donateur']].concat(nD > 1 ? s.donateurs.map(function (_, i) { return [String(i), 'Propre à ' + nomD(i)]; }) : []);
    zone.appendChild(bloc('Biens donnés', 'Valeur en pleine propriété.', s.biens.map(function (b, i) {
      return h('div', { classe: 'don-ligne' }, [champ(b, 'libelle', { placeholder: 'Bien (ex. maison de Vannes)', 'aria-label': 'Bien' }),
        champ(b, 'valeur', { type: 'number', min: '0', step: '1', placeholder: 'Valeur €', 'aria-label': 'Valeur', classe: 'don-montant' }),
        nD > 1 ? choix(b, 'proprio', props) : null, s.biens.length > 1 ? retirer(s.biens, i) : null]);
    }), ['Ajouter un bien', function () { s.biens.push({ libelle: '', valeur: '', proprio: 'commun' }); redessiner(); }]));

    var parentsOpt = [['tous', nD > 1 ? 'Enfant commun' : 'Enfant du donateur']].concat(nD > 1 ? s.donateurs.map(function (_, i) { return [String(i), 'Enfant de ' + nomD(i) + ' seulement']; }) : []);
    zone.appendChild(bloc('Enfants donataires', s.type === 'partage' ? 'Lot attribué à chacun, en pleine propriété ; la soulte est calculée sur des parts égales.' : 'Valeur donnée à chacun, en pleine propriété.', s.enfants.map(function (e, j) {
      return h('div', { classe: 'don-ligne' }, [champ(e, 'nom', { placeholder: 'Nom de l’enfant', 'aria-label': 'Nom de l’enfant' }),
        h('label', {}, ['né(e) le ', champ(e, 'naissance', { type: 'date' })]),
        champ(e, 'lot', { type: 'number', min: '0', step: '1', placeholder: s.type === 'partage' ? 'Lot €' : 'Valeur €', 'aria-label': 'Lot', classe: 'don-montant' }),
        nD > 1 ? choix(e, 'parents', parentsOpt) : null, s.enfants.length > 1 ? retirer(s.enfants, j) : null]);
    }), ['Ajouter un enfant', function () { s.enfants.push({ nom: '', naissance: '', lot: '', parents: 'tous' }); redessiner(); }]));

    zone.appendChild(bloc('Donations antérieures', 'Sources : actes présents au dossier, déclaration du collaborateur, retours des clients. Celles de plus de 15 ans sont écartées d’office.', s.anterieures.map(function (a, k) {
      return h('div', { classe: 'don-ligne' }, [
        choix(a, 'donateur', s.donateurs.map(function (_, i) { return [String(i), 'de ' + nomD(i)]; })),
        choix(a, 'enfant', s.enfants.map(function (_, j) { return [String(j), 'à ' + nomE(j)]; })),
        h('label', {}, ['le ', champ(a, 'date', { type: 'date' })]),
        champ(a, 'valeur', { type: 'number', min: '0', step: '1', placeholder: 'Valeur €', 'aria-label': 'Valeur', classe: 'don-montant' }),
        champ(a, 'libelle', { placeholder: 'Nature (ex. don manuel)', 'aria-label': 'Nature' }), retirer(s.anterieures, k)]);
    }), ['Ajouter une donation antérieure', function () { s.anterieures.push({ donateur: '0', enfant: '0', date: '', valeur: '', libelle: '' }); redessiner(); }]));

    var resultat = h('div', { classe: 'don-resultat' });
    zone.appendChild(h('div', { classe: 'don-ligne' }, [
      h('button', { classe: 'bouton', texte: 'Calculer', onclick: function () { montrer(resultat, calculer(versDonnees(s))); } }),
      h('button', { classe: 'bouton secondaire', texte: 'Effacer la saisie', onclick: function () { if (window.confirm('Effacer toute la saisie ?')) { s = vide(); redessiner(); } } })
    ]));
    zone.appendChild(resultat);
  }

  function montrer(zone, r) {
    zone.textContent = '';
    if (r.erreurs && r.erreurs.length) { r.erreurs.forEach(function (e) { zone.appendChild(h('p', { classe: 'don-erreur', texte: e })); }); return; }
    r.alertes.forEach(function (a) { zone.appendChild(h('p', { classe: 'don-alerte', texte: a })); });
    r.questions.forEach(function (q) { zone.appendChild(h('p', { classe: 'don-question', texte: 'Question : ' + q })); });

    var t = h('table', { classe: 'don-tableau' });
    t.appendChild(h('tr', {}, ['Enfant', 'Reçoit de', 'Pleine propriété', 'Base taxable', 'Rappel (15 ans)', 'Abattement', 'Taxable', 'Droits'].map(function (x) { return h('th', { texte: x }); })));
    r.enfants.forEach(function (e) {
      e.couples.forEach(function (c, k) {
        t.appendChild(h('tr', {}, [h('td', { texte: k ? '' : e.nom }), h('td', { texte: c.donateur_nom }), h('td', { texte: euros(c.recu_pp) }), h('td', { texte: euros(c.base) }),
          h('td', { texte: c.rappel ? euros(c.rappel) : '—' }), h('td', { texte: euros(c.abattement_utilise) }), h('td', { texte: euros(c.taxable) }), h('td', { texte: euros(c.droits) })]));
      });
      if (r.type === 'partage') t.appendChild(h('tr', { classe: 'don-sous' }, [h('td', { texte: '' }), h('td', { texte: 'Lot ' + euros(e.lot) + (Math.abs(e.soulte) >= 1 ? (e.soulte > 0 ? ' · doit une soulte de ' : ' · reçoit une soulte de ') + euros(Math.abs(e.soulte)) : '') }),
        h('td', { texte: '' }), h('td', { texte: '' }), h('td', { texte: '' }), h('td', { texte: '' }), h('td', { texte: 'Total' }), h('td', { texte: euros(e.droits) })]));
    });
    t.appendChild(h('tr', { classe: 'don-total' }, [h('td', { texte: 'Total des droits' })].concat([1, 2, 3, 4, 5, 6].map(function () { return h('td', { texte: '' }); })).concat([h('td', { texte: euros(r.total_droits) })])));
    zone.appendChild(t);
    var ecartees = r.anterieures.filter(function (a) { return !a.retenue; });
    if (ecartees.length) zone.appendChild(h('p', { classe: 'don-aide', texte: 'Écartées du rappel (antérieures au ' + fr(r.limite_rappel) + ' ou postérieures à l’acte) : ' + ecartees.map(function (a) { return fr(a.date) + ' (' + euros(a.valeur) + ')'; }).join(', ') + '.' }));

    var texte = texteActe(r), bloc = h('div', { classe: 'don-acte' });
    texte.forEach(function (p) { bloc.appendChild(h('h4', { texte: p.titre })); p.lignes.forEach(function (l) { var para = h('p', {}); para.appendChild(marquer(l)); bloc.appendChild(para); }); });
    zone.appendChild(h('h3', { texte: 'Texte pour l’acte' }));
    zone.appendChild(bloc);
    zone.appendChild(h('div', { classe: 'don-ligne' }, [h('button', { classe: 'bouton', texte: 'Copier pour l’acte', onclick: function (ev) {
      var html = texte.map(function (p) { return '<p><b>' + p.titre + '</b></p>' + p.lignes.map(function (l) {
        return '<p>' + l.replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }).replace(/⟦([^⟧]*)⟧/g, '<span style="background:#FFE764">$1</span>') + '</p>'; }).join(''); }).join('');
      var brut = texte.map(function (p) { return p.titre + '\n' + p.lignes.join('\n').replace(/[⟦⟧]/g, ''); }).join('\n\n');
      var b = ev.currentTarget;
      var fait = function () { b.textContent = 'Copié (montants surlignés)'; setTimeout(function () { b.textContent = 'Copier pour l’acte'; }, 2500); };
      try {
        if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([brut], { type: 'text/plain' }) })]).then(fait, function () { navigator.clipboard.writeText(brut).then(fait); });
        else navigator.clipboard.writeText(brut).then(fait);
      } catch (e) { window.alert('Copie impossible : sélectionnez le texte à la main.'); }
    } })]));
    zone.appendChild(h('p', { classe: 'don-aide', texte: r.hors_calcul + ' Droits arrondis à l’euro par couple donateur-enfant.' }));
  }

  var api = { afficher: afficher, calculer: calculer, texteActe: texteActe, bareme: bareme, droitsCouple: droitsCouple, partUsufruit: partUsufruit, age: age,
    euros: euros, fr: fr, ABATTEMENT_ENFANT: ABATTEMENT_ENFANT, RAPPEL_ANS: RAPPEL_ANS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else racine.MonetaDonation = api;
})(this);
