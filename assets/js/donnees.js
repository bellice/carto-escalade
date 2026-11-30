// donnees.js — lecture/normalisation des propriétés GeoJSON : identifiants,
// libellés, agrégats (max/médiane, bornes de cotation par site), et les
// prédicats de visibilité d'une falaise (mode "Cercles" + recherche/filtres).
// Aucune dépendance : ces fonctions travaillent uniquement sur les
// properties GeoJSON ou sur la forme "entree" construite par marqueurs.js.

// Le secteur n'est affiché/utilisé que s'il apporte une info distincte du nom
// (les falaises à secteur unique ont souvent secteur === nom dans les données).
export function secteurDistinct(p) {
  return p.secteur && p.secteur !== p.nom ? p.secteur : null;
}

// Identifiant unique d'une falaise. Depuis l'ajout des secteurs, plusieurs
// features peuvent partager le même "nom" (un même sommet, plusieurs
// secteurs) — nom seul ne suffit plus, d'où nom+secteur quand ils diffèrent.
export function cleFalaise(p) {
  const s = secteurDistinct(p);
  return s ? `${p.nom}::${s}` : p.nom;
}

// Identifiant d'URL lisible d'une falaise : nom, suivi du secteur quand il se
// distingue (même règle que cleFalaise), sans accents, en minuscules, séparé par
// des tirets. Calculé ici à partir des données et non stocké dedans :
// data.geojson est généré par un autre dépôt (escalade/scripts/export_geojson.py).
// Le slug dépend du texte du nom et du secteur, comme la clé : renommer une
// falaise change son slug.
const LIGATURES = { œ: 'oe', Œ: 'oe', æ: 'ae', Æ: 'ae', ß: 'ss', ø: 'o', Ø: 'o' };
export function slugFalaise(nom, secteur) {
  const s = secteur && secteur !== nom ? secteur : null;
  const slug = (s ? `${nom} ${s}` : nom)
    .replace(/[œŒæÆßøØ]/g, (c) => LIGATURES[c])
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'falaise';
}

// Slugs uniques pour une liste de propriétés de falaises d'un même lieu, dans
// le même ordre que la liste. Deux falaises au même slug de base : la première
// dans l'ordre alphabétique de leur clé garde le slug, les suivantes prennent
// -2, -3... Un suffixe ne prend jamais le slug propre d'une autre falaise.
// shortcut: l'ordre alphabétique des clés n'est pas stable si une falaise s'ajoute
// entre deux homonymes ; sans objet tant qu'aucune collision n'existe (0 sur les
// quatre lieux), à reconsidérer si une collision apparaît dans les données.
export function slugsFalaises(proprietes) {
  const lignes = proprietes
    .map((p, i) => ({ i, cle: cleFalaise(p), base: slugFalaise(p.nom, p.secteur) }))
    .sort((a, b) => (a.cle < b.cle ? -1 : a.cle > b.cle ? 1 : 0));
  const parBase = new Map();
  for (const l of lignes) parBase.set(l.base, (parBase.get(l.base) || 0) + 1);
  const pris = new Set(lignes.filter((l) => parBase.get(l.base) === 1).map((l) => l.base));
  const rang = new Map();
  const slugs = new Array(proprietes.length);
  for (const { i, base } of lignes) {
    if (parBase.get(base) === 1) {
      slugs[i] = base;
      continue;
    }
    let n = rang.get(base) || 0;
    let slug;
    do {
      n += 1;
      slug = n === 1 ? base : `${base}-${n}`;
    } while (pris.has(slug));
    rang.set(base, n);
    pris.add(slug);
    slugs[i] = slug;
  }
  return slugs;
}

// Texte affiché pour une falaise (titre de popup sur une ligne, autocomplétion,
// liens croisés) : "nom" seul, ou "nom · secteur" quand le secteur distingue.
export function libelleFalaise(p) {
  const s = secteurDistinct(p);
  return s ? `${p.nom} · ${s}` : p.nom;
}

// Pour chaque parking : les falaises (secteurs) qui le référencent — clé,
// sommet (nom) et secteur distinct séparément (pour pouvoir les regrouper
// par sommet dans la popup, voir champLiensFalaises dans champs-fiche.js) — et
// l'ensemble des "site" de ces falaises, pour le badge affiché sur la popup
// parking.
export function indexerParkingInfos(geojson) {
  const infos = new Map();
  geojson.features.forEach(f => {
    const p = f.properties;
    if (p.categorie !== 'falaise' || !p.parking_associe || !p.parking_associe.length) return;
    const cle = cleFalaise(p);
    const secteur = secteurDistinct(p);
    p.parking_associe.forEach(nomParking => {
      if (!infos.has(nomParking)) infos.set(nomParking, { falaises: [], sites: new Set() });
      const info = infos.get(nomParking);
      info.falaises.push({ cle, nom: p.nom, secteur });
      if (p.site) info.sites.add(p.site);
    });
  });
  return infos;
}

// nb_couenne/nb_gv ne sont PLUS calculés ici : précalculés à la
// GÉNÉRATION (voir scripts/export_geojson.py, repo escalade — le SQL y doit
// rester le miroir de ce que cotationVersValeur + la règle "facile ≤ 6a+"
// produisaient côté client). Ça permet de ne pas embarquer le détail
// voies_sportives dans le fichier web principal (chargé à la demande dans
// les popups, voir marqueurs.js) — c'était ~70% du poids du geojson.

// Temps de trajet EN VOITURE gîte -> parking, par le meilleur parking
// associé à chaque falaise (trajet_gite_min, sur la feature parking) —
// délibérément SANS l'approche à pied (approche_min, sur la falaise) :
// mélanger les deux donnait un chiffre composite qui ne correspondait plus à
// rien de précis (deux falaises servies par le même parking, mais à 5 min et
// 45 min de marche l'une de l'autre, se retrouvaient avec des temps
// "depuis le gîte" différents alors que le trajet routier réel est
// identique) — et surtout, plus la même grandeur que "Depuis le gîte" déjà
// affiché sur le popup parking (en voiture, seul). Un seul sens pour "depuis
// le gîte" dans toute l'app. L'approche à pied reste visible séparément,
// propre à chaque falaise (voir champ "Approche", popups.js) — pas perdue,
// juste hors de ce filtre. Minimum sur tous les parkings associés (un
// grimpeur choisirait le plus rapide, pas une moyenne). null si aucun
// parking associé n'a de trajet_gite_min renseigné — utilisé par le filtre
// "Depuis le gîte" (filtres.js) pour masquer les falaises trop éloignées, une
// falaise sans temps calculable reste affichée par défaut (on ne peut pas
// prouver qu'elle est hors plage).
export function calculerTempsDepuisGite(geojson) {
  const trajetParParking = new Map();
  geojson.features.forEach(f => {
    const p = f.properties;
    if (p.categorie === 'parking' && p.trajet_gite_min != null) {
      trajetParParking.set(p.nom, p.trajet_gite_min);
    }
  });

  const temps = new Map(); // cleFalaise -> minutes
  geojson.features.forEach(f => {
    const p = f.properties;
    if (p.categorie !== 'falaise') return;
    const noms = p.parking_associe || [];
    let meilleur = null;
    noms.forEach((nom) => {
      const gite = trajetParParking.get(nom);
      if (gite == null) return;
      if (meilleur == null || gite < meilleur) meilleur = gite;
    });
    if (meilleur != null) temps.set(cleFalaise(p), meilleur);
  });
  return temps;
}

// Table de référence des sources (voir export_geojson.py, sources_lookup) :
// une falaise ne porte qu'un topo_id/source_id (texte court), résolu ici en
// {nom, url, ...} une seule fois au chargement plutôt que de dupliquer ces
// champs sur chaque falaise côté export — même géojson.sources déjà exporté,
// jusqu'ici jamais lu côté site.
export function indexerSources(geojson) {
  const index = new Map();
  (geojson.sources || []).forEach(s => index.set(s.id, s));
  return index;
}

export function calculerMaxima(geojson) {
  const totaux = [], couennes = [], gvs = [];
  geojson.features.forEach(f => {
    if (f.properties.categorie !== 'falaise') return;
    const p = f.properties;
    totaux.push(p.nb_voie_total || 0);
    couennes.push(p.nb_couenne || 0);
    gvs.push(p.nb_gv || 0);
  });
  return {
    total: Math.max(0, ...totaux), totalMedian: mediane(totaux),
    couenne: Math.max(0, ...couennes), couenneMedian: mediane(couennes),
    gv: Math.max(0, ...gvs), gvMedian: mediane(gvs),
  };
}

function mediane(valeurs) {
  const tri = [...valeurs].sort((a, b) => a - b);
  const n = tri.length;
  if (!n) return 0;
  const milieu = Math.floor(n / 2);
  return n % 2 ? tri[milieu] : Math.round((tri[milieu - 1] + tri[milieu]) / 2);
}

// Cotation française -> position numérique continue sur une échelle 3a→9c+
// (0 à 20.5), pour placer la jauge min→max. Repli silencieux (jauge omise)
// si le texte ne correspond pas au format attendu.
export function cotationVersValeur(cotation) {
  if (!cotation) return null;
  const m = /^(\d)([abc])(\+)?$/.exec(String(cotation).trim());
  if (!m) return null;
  const chiffre = Number(m[1]);
  const lettre = { a: 0, b: 1, c: 2 }[m[2]];
  const plus = m[3] ? 0.5 : 0;
  return (chiffre - 3) * 3 + lettre + plus;
}

// Rattrape 3 formes non standard mais raisonnablement déductibles, présentes
// dans les topos les plus anciens (~2,5% des voies réelles — ex. certaines
// voies des Roches à Crest, issues d'une brochure plus ancienne que le reste).
// Vivait auparavant dans popups.js, à l'usage exclusif de l'histogramme.
// Remontée ici quand le filtre par fourchette a eu besoin exactement de la
// même règle : deux copies auraient signifié deux vérités à maintenir, et un
// écart possible entre ce que le filtre compte et ce que la fiche affiche.
// Grades d'artif ("A0" à "A5", "B1", "C1") isolés dans une cotation composée.
const ARTIF_ISOLE = /(^|[/-])[ABC]\d(?=$|[/-])/g;

// Équivalence UIAA (chiffres romains, voies trad) -> française, table courante
// à ±1 demi-cran près selon les sources. Sert au positionnement dans le
// filtre, la fiche garde la cotation telle que saisie.
const UIAA_VERS_FRANCAISE = {
  'V-': '4c', V: '5a', 'V+': '5b',
  'VI-': '5c', VI: '6a', 'VI+': '6a+',
  'VII-': '6b', VII: '6b+', 'VII+': '6c',
};

export function approximerCotation(cotation) {
  if (!cotation) return null;
  let texte = String(cotation).trim();
  if (UIAA_VERS_FRANCAISE[texte]) return { label: UIAA_VERS_FRANCAISE[texte] };
  // Cotation composée avec un grade d'artif ("5c/A1", "A1/6c", "C1-5b") : on
  // se fie à la cotation française écrite sur la même voie. Sans partie
  // française ("A1", "A1/A2"), rien à placer.
  const sansArtif = texte.replace(ARTIF_ISOLE, '$1');
  if (sansArtif !== texte) {
    texte = sansArtif.replace(/^[/-]+|[/-]+$/g, '');
    if (!texte) return null;
    return cotationVersValeur(texte) != null ? { label: texte } : approximerCotation(texte);
  }
  // Fourchette abrégée ("6a/b" pour 6a/6b) : borne haute.
  const abregee = /^(\d)[abc]\/([abc]\+?)$/.exec(texte);
  if (abregee) return { label: `${abregee[1]}${abregee[2]}` };
  // Lettrée + "-" (ex. "6a-") : le "-" est ignoré plutôt que de basculer vers
  // le cran précédent (6a- rejoint 6a, pas 5c+ — reste dans SA lettre, pas
  // dans une colonne qui semblerait être une autre cotation réelle).
  let m = /^(\d)([abc])-$/.exec(texte);
  if (m) return { label: `${m[1]}${m[2]}` };
  // Fourchette ("6c/7a", "2b/3b", "7b-7c") : on retient la BORNE HAUTE.
  // Apparue avec le topo de Pen-Hir, absente des donnees dromoises.
  // Le separateur doit avoir quelque chose a sa droite, sinon "6a-" (suffixe,
  // traite juste au-dessus) serait lu comme une fourchette vide.
  // La borne haute est renvoyee telle quelle si elle est DEJA standard : y
  // recurser rendrait null, cette fonction ne traitant que le non-standard.
  const fourchette = /^(.+?)[/-](.+)$/.exec(texte);
  if (fourchette) {
    const haute = fourchette[2].trim();
    return cotationVersValeur(haute) != null ? { label: haute } : approximerCotation(haute);
  }
  // Chiffre seul + "-" (ex. "4-", ancienne cotation) : bas de fourchette.
  m = /^(\d)-$/.exec(texte);
  if (m) return { label: `${m[1]}a` };
  // Chiffre seul + "+" (ex. "4+") : haut de fourchette. Symetrique de "4-",
  // qui existait deja -- son absence laissait 6 voies de Pen-Hir hors de
  // l'histogramme sans raison.
  m = /^(\d)\+$/.exec(texte);
  if (m) return { label: `${m[1]}c` };
  // Chiffre seul (ex. "4") : milieu de fourchette.
  m = /^(\d)$/.exec(texte);
  if (m) return { label: `${m[1]}b` };
  return null;
}

// Valeur numérique d'une cotation, forme non standard comprise. C'est la
// fonction à utiliser dès qu'on POSITIONNE une voie (histogramme, filtre par
// fourchette) ; cotationVersValeur reste stricte et sert là où une estimation
// n'aurait pas sa place.
export function valeurCotationApprochee(cotation) {
  const directe = cotationVersValeur(cotation);
  if (directe != null) return directe;
  const estimee = approximerCotation(cotation);
  return estimee ? cotationVersValeur(estimee.label) : null;
}

// Nombre de voies d'une falaise dont la cotation tombe dans [min, max]
// (bornes incluses, exprimées en valeurs numériques). Lit le résumé compact
// `cotations` embarqué dans data.geojson — pas besoin de routes/*.json, qui
// n'est chargé qu'à l'ouverture d'une fiche.
export function compterDansFourchette(cotations, min, max) {
  if (!cotations) return 0;
  let total = 0;
  for (const [cotation, nombre] of Object.entries(cotations)) {
    const valeur = valeurCotationApprochee(cotation);
    // Cotation illisible (ex. "A1", "V4") : jamais comptée dans une
    // fourchette, faute de savoir où la placer.
    if (valeur != null && valeur >= min && valeur <= max) total += nombre;
  }
  return total;
}

// En mode thématique (tout sauf "aucun"), une falaise sans donnée pour la
// grandeur affichée (0 ou absente) n'a rien à montrer sur ce thème : un
// petit cercle laisserait croire à une petite quantité plutôt qu'à une
// absence. Utilisée à la fois pour exclure ces falaises de la SOURCE native
// (construireSourceFalaises, symboles.js) et de la cascade de visibilité des
// parkings (appliquerFiltres, visibilite.js) — sinon un parking reste affiché
// seul, sans qu'aucune falaise visible ne justifie sa présence sur ce thème.
export function estFalaiseVideDansMode(entree, mode, pratique = 'tous') {
  // Aucun filtre de voie actif (ni pratique, ni type, ni fourchette de
  // cotation) : un secteur sans voie saisie reste affiché.
  if (mode === 'aucun' && pratique === 'tous' && !entree.nbParTypeFourchette) return false;
  return !valeurSelection(entree, mode, pratique);
}

// Nombre de voies d'un secteur qui correspondent à ce qui est sélectionné :
// c'est la grandeur que la taille du cercle représente. Une seule règle pour
// toutes les combinaisons ("pratique" = sportive / trad / artificielle ou
// "tous", "mode" = couenne / gv ou "aucun") :
//  - rien de sélectionné : toutes les voies du secteur ;
//  - une pratique : ses voies (nb_voie_<pratique>) ;
//  - un type de voie : ses voies, toutes pratiques confondues ;
//  - les deux : les voies qui sont à la fois de cette pratique ET de ce type
//    (une voie trad peut être en couenne ou en grande voie) — lu dans
//    nb_par_type, le croisement précalculé à l'export ;
//  - une fourchette de cotation active (entree.nbParTypeFourchette, posé par
//    filtres.js) : seules comptent les voies dont la cotation est dans les
//    bornes, en plus de la pratique et du type choisis.
export function valeurSelection(entree, mode, pratique = 'tous') {
  const croise = entree.nbParTypeFourchette;
  if (!croise && mode === 'aucun') {
    return pratique === 'tous' ? entree.nbVoies : (entree.nbStyle[pratique] ?? 0);
  }
  const styles = pratique === 'tous' ? STYLES : [pratique];
  const types = mode === 'aucun' ? ['couenne', 'gv'] : [mode];
  const table = croise || entree.nbParType;
  return styles.reduce((total, s) => total + types.reduce((t, type) => t + (table[s]?.[type] ?? 0), 0), 0);
}

// Voies d'un secteur dans la fourchette de cotation [min, max], sous la même
// forme que nb_par_type ({style: {couenne|gv: n}}). cotationsParType est le
// croisement style x type x cotation de l'export ({style: {type: {cotation:
// n}}}). Une cotation que le site ne sait pas placer (artif "A1", trad "V+")
// n'est jamais comptée, comme dans compterDansFourchette.
export function compterCroiseDansFourchette(cotationsParType, min, max) {
  const resultat = {};
  for (const [style, parType] of Object.entries(cotationsParType || {})) {
    for (const [type, parCotation] of Object.entries(parType)) {
      for (const [cotation, nombre] of Object.entries(parCotation)) {
        const valeur = valeurCotationApprochee(cotation);
        if (valeur == null || valeur < min || valeur > max) continue;
        resultat[style] ??= {};
        resultat[style][type] = (resultat[style][type] ?? 0) + nombre;
      }
    }
  }
  return resultat;
}

// Max et médiane de la grandeur ci-dessus sur les secteurs qui en ont (ceux
// qui n'en ont pas sont masqués, voir estFalaiseVideDansMode) : les repères de
// la légende des cercles (1 / médiane / max).
export function statsSelection(entries, mode, pratique = 'tous') {
  const valeurs = entries
    .filter((e) => e.cat === 'falaise')
    .map((e) => valeurSelection(e, mode, pratique))
    .filter((v) => v > 0);
  return { max: Math.max(0, ...valeurs), median: mediane(valeurs) };
}

// Pratiques de grimpe filtrables d'un secteur, dans l'ordre d'affichage. La
// moulinette est un 4e compteur des données (nb_voie_moulinette), volontairement
// HORS filtre : ce n'est pas une pratique qu'on choisit d'aller chercher, et un
// choix de plus alourdirait un contrôle fait pour trois. Un secteur
// moulinette seul n'a donc aucune pratique (voir estDuStyle).
// Axe distinct de "Type de voie" (couenne / grande voie, nb_couenne / nb_gv) :
// une voie sportive peut être l'une ou l'autre, ne pas les mélanger.
export const STYLES = ['sportive', 'trad', 'artificielle'];

// Styles présents sur un secteur, déduits des seuls compteurs (jamais d'une
// cotation : "6c/A0" reste une voie sportive, pas de l'artif). Tableau, pas
// enum : un secteur est souvent multi-styles. Vide = aucun compteur renseigné.
export function deriverStyles(p) {
  return STYLES.filter((style) => (p[`nb_voie_${style}`] ?? 0) > 0);
}

// Vrai si le secteur porte la pratique choisie ("tous" = aucun filtre). Choix
// unique : sportive, trad ou artificielle. Un secteur sans pratique connue ne
// peut satisfaire aucun choix (même règle que l'ensoleillement).
// Miroir exact de la condition posée sur la couche native (visibilite.js,
// appliquerFiltres) : les deux doivent rester d'accord.
export function estDuStyle(entree, pratique) {
  return pratique === 'tous' || entree.types.includes(pratique);
}

// Directions du matin (soleil levant) / de l'après-midi (soleil couchant),
// vues depuis l'hémisphère nord (France).
const DIRECTIONS_MATIN = new Set(['E', 'NE', 'SE']);
const DIRECTIONS_APRES_MIDI = new Set(['O', 'SO', 'NO']);

// Catégorise l'ensoleillement d'une falaise depuis son tableau `orientation`
// (points cardinaux/intercardinaux français, ex. ['S','SO']) — variable
// CATÉGORIELLE (nominale), affichée par la couleur du mode "Ensoleillement"
// (voir symboles.js), jamais par la taille (cf. l'en-tête de symboles.js sur
// Bertin/Cleveland & McGill).
//
// Règle de priorité pour les orientations MULTIPLES (26 % des falaises en
// Drôme, ex. ['S','SO'], ['N','S','E']) — vérifiée sur les 222 falaises
// réelles des 3 lieux avant d'être figée ici :
//  1. Tableau vide/absent -> 'aucune' (donnée manquante — DISTINCT du point
//     cardinal N, une exposition connue, pas une absence de mesure : les
//     confondre masquerait que 26 falaises drômoises sont "Nord" plutôt
//     qu'"inconnues", un cas plus fréquent que "aucune donnée" elle-même,
//     16 falaises).
//  2. 'N' ignoré puis, s'il ne reste plus rien -> 'nord' (orientation
//     connue, jamais/peu ensoleillée).
//  3. 'S' présent, seul ou combiné (ex. ['S','SO'], ['N','S','E']) ->
//     'journee' : le repère le plus fiable d'un ensoleillement prolongé,
//     prioritaire sur tout le reste.
//  4. Sinon, matin ET après-midi tous deux présents (ex. ['N','E','O']) ->
//     'journee' aussi : visible aux deux moments, donc ensoleillée une
//     bonne part de la journée, même sans passer par le plein sud.
//  5. Sinon, matin seul ou après-midi seul -> la catégorie correspondante.
export function categoriserEnsoleillement(orientation) {
  const dirs = (orientation || []).map(d => String(d).trim()).filter(Boolean);
  if (!dirs.length) return 'aucune';
  const sansNord = dirs.filter(d => d !== 'N');
  if (!sansNord.length) return 'nord';
  if (sansNord.includes('S')) return 'journee';
  const matin = sansNord.some(d => DIRECTIONS_MATIN.has(d));
  const apresMidi = sansNord.some(d => DIRECTIONS_APRES_MIDI.has(d));
  if (matin && apresMidi) return 'journee';
  if (matin) return 'matin';
  if (apresMidi) return 'apres-midi';
  return 'aucune'; // défensif : direction cardinale inconnue, ne devrait pas arriver
}

