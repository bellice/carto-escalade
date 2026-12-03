// symboles.js — cercles proportionnels des falaises (taille, remplissage,
// légende) : la traduction visuelle des grandeurs quantitatives du mode
// "Cercles" en figurés ponctuels sur la carte.

import { estFalaiseVideDansMode, valeurSelection, statsSelection } from './donnees.js';

// Rayon min/max des cercles proportionnels (falaises) — taille VISUELLE
// réelle. La zone cliquable des marqueurs DOM est fixée en CSS (--cote).
// Diamètre 14px → 52px (ratio ~3.7, ~14x en surface) : le contraste de taille
// reste lisible.
const RAYON_MIN = 7;
const RAYON_MAX = 26;

// Rayon proportionnel à la valeur (donc à la surface, pas au rayon, comme la
// racine carrée classique) — mais avec la correction de Flannery : James
// Flannery (1971) a montré empiriquement que les lecteurs de carte
// sous-estiment perceptuellement la taille des grands cercles par rapport
// aux petits sous un exposant 0.5 strict. Son exposant empirique (0.5716)
// accentue légèrement l'écart entre petites et grandes valeurs pour mieux
// correspondre à la perception réelle.
const EXPOSANT_FLANNERY = 0.5716;

function calculerRayon(valeur, max) {
  if (!max) return RAYON_MIN;
  return RAYON_MIN + (RAYON_MAX - RAYON_MIN) * Math.pow((valeur || 0) / max, EXPOSANT_FLANNERY);
}

// Remplissage représentatif d'un mode (couleur unie). Utilisée à la fois par
// couleurFalaisePourMode() (couche native MapLibre — qui résout le var(--...)
// en hex, MapLibre n'acceptant pas var() dans les expressions de style) et
// par construireLegendeFalaises() pour les cercles de référence : une seule
// source de vérité, sinon la légende peut afficher une couleur différente de
// ce qui est réellement sur la carte.
//
// Pas de mode combiné "type de voie" (couenne+grande voie sur un même
// marqueur) : testé en camembert proportionnel (conic-gradient), retiré —
// couenne/grande voie est une variable catégorielle (nominale), qui se code
// par la teinte (Bertin), pas par un diagramme en secteurs (l'œil compare
// mal les angles/aires, Cleveland & McGill — encore plus vrai en petits
// multiples sur une carte). Vérifié sur les vraies données avant de trancher
// entre "retirer" et "remplacer par un code couleur à 3 classes" : près de
// la moitié des falaises (48/109) sont mixtes couenne+grande voie — un code
// couleur à 3 classes (couenne/grande voie/mixte) aurait perdu leur ratio
// réel sans gagner grand-chose en retour. Les deux modes "Couenne" et
// "Grande voie" (déjà ci-dessous, cercles pleins sans ambiguïté) couvrent
// déjà le besoin séparément.
const REMPLISSAGE_VUE_REDUITE = 'var(--clay)';

function remplissagePourMode(mode) {
  if (mode === 'couenne') return 'var(--couenne)';
  if (mode === 'gv') return 'var(--gv)';
  return REMPLISSAGE_VUE_REDUITE;
}

// Quelle grandeur (max + médiane) affiche la mini-légende selon le type de voie
// ET la pratique sélectionnés (voir valeurSelection, donnees.js). La couleur
// ne suit que le type : la pratique change la taille, pas la teinte.
// vueReduite : vue d'ensemble ou bouton « Épurer ». Les cercles y prennent tous
// la couleur de base, quel que soit le mode (voir expressionCouleurCercles,
// couche-falaises.js, qui lit la même --clay) : la pastille de la légende doit
// montrer cette couleur-là, pas celle que le mode prendrait en vue rapprochée.
export function infosLegendePourMode(mode, entries, pratique = 'tous', vueReduite = false) {
  const remplissage = vueReduite ? REMPLISSAGE_VUE_REDUITE : remplissagePourMode(mode);
  return { ...statsSelection(entries, mode, pratique), remplissage };
}

// Redessine une falaise selon le mode "Type de voie" choisi.
// La taille encode toujours UNE seule grandeur quantitative à la fois (cf.
// sémiologie graphique) — laquelle dépend du mode : nombre de voies total,
// ou nombre en couenne / grande voie seul, quand on veut comparer
// spécifiquement une sous-catégorie entre falaises (comptage brut, pas une
// proportion — plus lisible et plus actionnable pour la logistique qu'une
// "part", qui masquait la taille réelle du secteur). La fourchette de
// cotation est un filtre indépendant (filtres.js), pas un mode de taille : elle
// n'entre pas ici. Le remplissage suit la même logique : uni / teinte dédiée
// par sous-catégorie (grande voie-couenne, catégorielle donc couleur, pas
// taille).
// Couleur "plume" d'un mode pour la COUCHE NATIVE MapLibre. remplissagePourMode
// renvoie un var(--...) : parfait pour le DOM/la légende, mais MapLibre ne
// résout pas var() dans les expressions de style (circle-color). On lit donc
// la valeur calculée de la variable une fois (les couleurs sont fixes).
export function couleurFalaisePourMode(mode) {
  const nom = remplissagePourMode(mode);
  if (!nom.startsWith('var(')) return nom;
  const nomVar = nom.slice(4, -1).trim();
  return getComputedStyle(document.documentElement).getPropertyValue(nomVar).trim() || '#a8452f';
}

// Construit la FeatureCollection GeoJSON de la couche native "falaises"
// (rendu GPU, plus de marqueurs DOM — voir carte.js) : une feature par falaise
// VISIBLE pour le mode "Cercles" courant (celles vidées par le thème en sont
// exclues, comme l'ancienne classe marqueur-invisible). Chaque feature porte
// ce qu'il faut pour le rendu data-driven ET les filtres :
//  - cle : identifiant stable (promoteId) pour le feature-state (surbrillance)
//  - r : rayon en px (formule de Flannery, PRÉCALCULÉE — pas d'opérateur
//    puissance dans les expressions de style)
//  - valeur : pour l'ordre de dessin et la légende
//  - recherche : texte bas-de-casse pour le filtre de recherche
//  - ensoleillement / styles / nbDansFourchette : lus par les filtres du même nom
//    (map.setFilter dans carte.js), pas par ce fichier
// Triées par valeur DÉCROISSANTE : le plus petit est peint en dernier (dessus),
// même règle que l'ancien réordonnancement DOM des cercles.
// "epuree" (bouton "Épurer") : force un rayon constant sans toucher au
// filtrage par "mode" — questions différentes, donc combinables (un filtre
// "Grandes voies" actif le reste une fois la vue épurée).
export function construireSourceFalaises(entries, mode, maxima, epuree, pratique = 'tous') {
  const features = [];
  entries.forEach((entree) => {
    if (entree.cat !== 'falaise') return;
    if (estFalaiseVideDansMode(entree, mode, pratique)) return;
    const valeur = valeurSelection(entree, mode, pratique);
    features.push({
      type: 'Feature',
      properties: {
        cle: entree.cle,
        valeur,
        // RAYON_MIN, pas un nouveau nombre — plus grand que le point de très
        // loin (3.5px) : ici on reste zoomé, plus de place à l'écran.
        r: epuree ? RAYON_MIN : calculerRayon(valeur, maxima.total),
        recherche: entree.recherche,
        // Lus par les filtres "Ensoleillement" et "Cotation des voies"
        // (map.setFilter dans visibilite.js), pas par ce fichier. La cotation
        // agit aussi sur "valeur" (voir valeurSelection).
        // nbDansFourchette est recalculé par majFourchette (filtres.js) à chaque
        // changement de bornes ; la source est reconstruite dans la foulée.
        ensoleillement: entree.ensoleillement,
        // Texte et non tableau : les tableaux traversent mal le découpage en
        // tuiles de MapLibre. Lu par le filtre "Style" (index-of, comme
        // "recherche") ; aucun des trois noms n'est contenu dans un autre.
        styles: entree.types.join(' '),
        nbDansFourchette: entree.nbDansFourchette ?? 0,
      },
      geometry: { type: 'Point', coordinates: [entree.lon, entree.lat] },
    });
  });
  features.sort((a, b) => b.properties.valeur - a.properties.valeur);
  return { type: 'FeatureCollection', features };
}

const NOTE_ZOOM = 'Zoomez pour voir la taille proportionnelle';

// Mini-légende à cercles de référence (min / médiane / max de la grandeur
// affichée — 3 repères, pas 2, pour pouvoir interpoler une valeur intermédiaire
// à l'œil), convention standard pour une carte à symboles proportionnels.
// Le rayon de chaque repère passe par calculerRayon(), la même formule que
// pour les marqueurs réels : sinon le repère "1" ne correspondrait pas à la
// taille qu'aurait une vraie falaise à 1 voie sur la carte.
export function construireLegendeFalaises(max, median, remplissage, raisonSansTaille, echelle) {
  // Pastille des secteurs (à côté de Parkings dans .legende-cats),
  // couleur du mode "Cercles" actif.
  // « Secteurs » et non « Falaises » : un point de la carte est un couple
  // site+secteur (111 points pour 37 noms de falaise en Drôme, 60 pour 10 en
  // Bretagne).
  const zoneFalaises = document.getElementById('cle-falaises-zone');
  if (zoneFalaises) {
    zoneFalaises.style.setProperty('--remplissage', remplissage);
  }

  const conteneur = document.getElementById('legende-falaises');
  if (!conteneur) return;
  if (!max) { conteneur.innerHTML = ''; return; }
  // Deux raisons de n'afficher aucune taille, deux messages : zoomer résout
  // le mode "zoom", pas le mode "épurée" (bouton enclenché) — dire "zoomez"
  // dans ce cas serait trompeur.
  if (raisonSansTaille === 'zoom') {
    // Déjà dans le HTML au chargement : le remplacer créerait un nouvel
    // élément, repeint plus tard (voir gabarit-carte.html, LCP).
    const note = conteneur.firstElementChild;
    if (conteneur.childElementCount === 1 && note.classList.contains('legende-note')
      && note.textContent === NOTE_ZOOM) return;
    conteneur.innerHTML = `<span class="legende-note">${NOTE_ZOOM}</span>`;
    return;
  }
  if (raisonSansTaille === 'epuree') {
    conteneur.innerHTML = `
      <span class="legende-note">Taille masquée — vue épurée</span>`;
    return;
  }
  // "max"/"median" restent propres au thème affiché (1/médiane/max réels de
  // ce thème, pour des repères parlants) — mais leur RAYON se calcule sur
  // "echelle" (toujours maxima.total) : même une falaise au max de son
  // thème peut donc rester visuellement modeste si ce thème est peu présent
  // au global (ex. grande voie) — cohérent avec construireSourceFalaises().
  const repere = (valeur) => `
    <span class="repere-taille">
      <span class="cercle-repere"></span>
      <span>${valeur}</span>
    </span>`;
  const valeurs = (median > 0 && median < max) ? [1, median, max] : [1, max];
  conteneur.innerHTML = `
    <div class="reperes-taille">
      ${valeurs.map(repere).join('')}
    </div>`;
  // Taille posée en CSSOM, par variable CSS : un attribut style="…" ajouté par
  // innerHTML serait refusé par la CSP (style-src sans 'unsafe-inline') et
  // ramènerait les cercles à leur bordure.
  conteneur.querySelectorAll('.cercle-repere').forEach((cercle, i) => {
    cercle.style.setProperty('--taille-cercle', `${calculerRayon(valeurs[i], echelle) * 2}px`);
  });
}
