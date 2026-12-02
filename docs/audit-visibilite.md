# Audit de visibilité des éléments d'interface sur mobile

Audit en lecture seule du 2 décembre 2026. Les sections 1 à 11 décrivent le site tel qu'il était au moment de l'audit, avant toute correction. La section 12, « Suites données », dit ce qui a été corrigé, avec les commits, les mesures avant et après, les écarts et les limites.

Question posée : sur téléphone, les bordures et séparations des filtres et des boutons semblent peu visibles. Est-ce un défaut mesurable, ou une perception ? Et les zones du site sont-elles cohérentes entre elles ?

Cet audit prolonge [audit-visuel.md](audit-visuel.md). Ce dernier a calculé des contrastes sur des aplats, à partir des jetons. Celui-ci mesure dans des navigateurs réels, sur des pages rendues, et couvre aussi les tailles de cible, les écarts et les contrôles natifs.

## Synthèse

**Le problème est objectif, et il tient à une incohérence entre composants plus qu'à un défaut de la palette.**

1. Sur 13 familles de contrôles à contour, mesurées au repos, **2 ont un contour à 3:1 ou plus** (les pastilles de filtre et la bascule Carte / Filtres, à 5,47 et 6,19:1) et **11 sont à 1,21 ou 1,36:1** : le champ de recherche, « Voir », « Préparer », « Épurer », « Tout voir », la liste De / à de cotation, « Réinitialiser », le tri des voies, « Voir le détail des voies », « Retour à la fiche » et la copie GPS. Dans la vue Filtres, une pastille à 6,19:1 est posée à côté d'une liste déroulante à 1,36:1, d'un champ à 1,21:1 et de quatre filets de séparation à 1,36:1. Les éléments qui flottent sont ceux-là.
2. Le jeton `--stone-dark` (`#ddd8c9`) fait 1,36:1 sur `--paper` et 1,21:1 sur `--stone` (l'en-tête et la zone de recherche). Il sert à la fois de filet de contrôle, de filet de séparation et de barre d'affordance. Les pastilles de filtre ont déjà été corrigées vers `--muted`, le reste ne l'a pas été (voir la section 8.3 de l'audit précédent).
3. **Les cibles tactiles ne tiennent pas la règle des 44 px** dans les fiches, dans la vue Filtres et dans la recherche : 12 familles de composants entre 20 et 39 px de côté. La liste déroulante de cotation devrait faire 44 px, une règle existe, mais une feuille chargée après elle l'annule (`min-height: 32px` dans `adaptations.css`). Le test de cibles du dépôt n'ouvre aucune fiche et ne détecte que les cibles sous 24 px.
4. **Sur WebKit (donc tous les navigateurs d'iPhone), le curseur « Trajet depuis le gîte » a un pouce blanc** (1,04:1 contre `--paper`, contour à 2,15:1 au mieux) et une piste restante à 1,43:1. Sur Chromium le pouce est vert à 9,33:1 et la piste à 2,03:1.
5. **Le texte est conforme AA partout** (minimum 5,47:1) et AAA pour tout ce qui est en `--ink`, `--forest` ou `--teal-dark`. Tout le texte secondaire en `--muted` (6,19:1) est sous le 7:1 visé en plein soleil.
6. **Aucune différence entre les quatre pages carte** : elles partagent les mêmes feuilles de style, et les mesures sont identiques à ce que le contenu impose (longueur des listes). Les incohérences sont entre zones (carte, filtres, fiche, pages statiques), pas entre lieux.
7. **Chromium et WebKit donnent les mêmes mesures** sur 167 signatures d'éléments sur 171. Les 4 écarts sont la hauteur du `<select>` (32 contre 35 px), la couleur du glyphe de la croix de fermeture (deux signatures) et un bouton natif de la charte graphique, qui n'est pas publiée. Le curseur natif, mesuré à part sur les pixels d'une capture, diffère aussi (point 4).

Le reste, ce qui est conforme mais pourrait paraître flou, est en section 6. Il s'agit d'hypothèses : aucun grimpeur n'a été testé.

## 1. Inventaire

Pages mesurées à 375 px de large, hauteur 812 px, pointeur tactile (`hasTouch`, `isMobile`, `(pointer: coarse)` vrai dans les deux moteurs).

| Page | Fichier | Publiée | États mesurés |
|---|---|---|---|
| Accueil | `index.html` | oui | défaut |
| Mentions légales | `mentions-legales.html` | oui | défaut |
| Sources | `sources.html` | oui | défaut |
| 404 | `404.html` | oui | défaut (hors liste demandée, ajoutée par complétude) |
| Carte Drôme, Crozon, Dentelles, Cassis | `<lieu>/index.html` | oui | carte, recherche saisie, vue Filtres au repos, vue Filtres avec filtres actifs, fiche de secteur, détail des voies, fiche de parking, fiche de gîte (Drôme et Crozon seulement : les deux autres lieux n'ont pas de gîte) |
| Charte graphique | `charte-graphique.html` | **non** (exclue par `_config.yml`) | défaut |
| Rédaction | `redaction.html` | **non** (exclue par `_config.yml`) | défaut |

Éléments d'interface par zone, tels que relevés dans le DOM :

| Zone | Éléments |
|---|---|
| En-tête | lien « ← Accueil », titre, bouton « Préparer », filet inférieur |
| Recherche | champ, bouton « × », bouton « Voir », filet inférieur |
| Légende | pastilles Secteurs / Parkings / Gîte, bouton « Épurer », cercles de référence, cadre de la légende |
| Bascule mobile | boutons « Carte » et « Filtres » |
| Filtres | pastilles de type de voie et de style, listes De / à, pastilles d'ensoleillement, curseur de trajet, « Réinitialiser », filets entre groupes |
| Commandes de la carte | zoom, boussole (MapLibre), « Tout voir » |
| Fiche (feuille basse) | poignée, croix, étiquette de catégorie, rose des vents, histogramme, « Itinéraire », copie GPS, liens de secteurs, « Voir sur Oblyk / C2C », « Acheter ce topo », « Partager », « Voir le détail des voies » |
| Détail des voies | « Retour à la fiche », tri Cotation / Position, lignes de voies |
| Marqueurs | parking, gîte, libellés de site et de secteur |
| Pages statiques | liens de l'accueil, pied de page, liens des mentions et des sources |

Les pages statiques n'ont ni bouton ni champ de formulaire : leurs seuls contrôles sont des liens. Il n'y a pas de pied de page sur les pages carte.

## 2. Méthode

- **Outil.** Un script Playwright (non versionné, conservé hors dépôt) sert le dépôt par `tests/serveur.js`, ouvre chaque page, déclenche chaque état, et lit dans le DOM les styles calculés de chaque élément visible : couleurs, bordures, taille, police. Le fond effectif est recomposé en remontant les ancêtres (alpha compris). Les éléments posés sur la carte sans fond propre sont comparés à la couleur « terre » du style `positron` (`rgb(242,243,240)`, relevée dans l'audit précédent).
- **Moteurs.** Chromium 1234 et WebKit 2336 (builds Playwright). Les mesures sont en pixels CSS. Les pixels du curseur natif (3.4) viennent d'une capture à l'échelle 1.
- **Formule.** Rapport de contraste WCAG 2.x sur la luminance relative sRGB. Le contraste d'une bordure se compare au fond extérieur (celui du parent). Quand le contrôle a un remplissage, il est aussi calculé contre le remplissage.
- **Cible tactile.** Boîte du contrôle, agrandie du pseudo-élément `::after` absolu quand il y en a un (la zone étendue des boutons de l'en-tête). Pour une pastille de filtre, la cible est le `<label>`. L'écart est la distance entre boîtes visibles de deux contrôles de la même zone (les cadres MapLibre passent sous la feuille et fausseraient la mesure).
- **Les nombres sont des rapports de contraste** (`n:1`), des pixels CSS, ou des écarts en pixels CSS.

### Seuils

| Critère | Seuil WCAG | Cible terrain (plein soleil, demandée) |
|---|---|---|
| Contraste d'interface (WCAG 1.4.11) | 3:1 | 4,5:1 |
| Contraste du texte (WCAG 1.4.3) | 4,5:1 (AA) | 7:1 (AAA) |
| Cible tactile (WCAG 2.5.5 AAA, règle du site) | 44 px | 44 px |
| Écart entre cibles | 8 px (recommandation) | 8 px |
| Épaisseur de bordure | 1 px (recommandation) | 1 px |

Une valeur sous le seuil WCAG est classée **objective** (section 4). Une valeur au-dessus du seuil WCAG mais sous la cible terrain est **objective par rapport à la cible terrain** (section 5). Une valeur au-dessus de tout et soupçonnée d'être perçue floue est **subjective** (section 6, non corrigée sans validation).

### Modèle de reflet (indicatif)

Le plein soleil ajoute de la lumière réfléchie à l'écran. Un modèle simple additionne une luminance constante `v` aux deux couleurs avant de calculer le rapport. Les valeurs de `v` (0,05 ombre claire, 0,15 plein jour, 0,30 plein soleil) sont des hypothèses, non des mesures d'appareil. Elles servent à comparer les éléments entre eux.

| Paire | à l'intérieur | v = 0,05 | v = 0,15 | v = 0,30 |
|---|---|---|---|---|
| Bordure `--stone-dark` sur `--paper` | 1,36 | 1,34 | 1,30 | 1,26 |
| Bordure `--stone-dark` sur `--stone` (en-tête) | 1,21 | 1,19 | 1,17 | 1,15 |
| Bordure `--muted` sur `--paper` (pastilles) | 6,19 | 4,97 | 3,70 | 2,82 |
| Texte `--muted` sur `--paper` | 6,19 | 4,97 | 3,70 | 2,82 |
| Texte `--forest` sur `--paper` | 9,33 | 6,69 | 4,48 | 3,20 |
| Texte `--ink` sur `--paper` | 14,09 | 8,70 | 5,22 | 3,52 |
| Case d'histogramme couenne sur `--paper` | 3,08 | 2,80 | 2,42 | 2,08 |
| Piste restante du curseur, Chromium | 2,03 | 1,94 | 1,79 | 1,64 |
| Piste restante du curseur, WebKit | 1,43 | 1,41 | 1,36 | 1,30 |

Lecture : aux trois niveaux de reflet, les bordures `--stone-dark` restent entre 1,15 et 1,34:1. Les bordures `--muted` perdent plus en valeur absolue, et restent au-dessus de 3:1 jusqu'à `v` = 0,15. L'écart entre les deux familles de contours persiste quelle que soit la lumière.

## 3. Mesures

Les mesures sont identiques sur les quatre pages carte pour un même élément (les plages de valeurs viennent du contenu : texte plus ou moins long). « Écart » : distance au contrôle voisin le plus proche de la zone, en px, sans voisin affiché `—`. « Bordure / fond » : contraste de la bordure contre le fond extérieur. « fond seul » : pas de bordure, le contraste donné est celui du remplissage contre le fond. Pages : « 4 cartes » = Drôme, Crozon, Dentelles, Cassis.

### 3.1 Cibles (boutons, liens, champs, pastilles)

| Zone | Élément | État | Pages | Cible px | Écart px | Bordure px | Bordure / fond | Texte / fond | Police px |
|---|---|---|---|---|---|---|---|---|---|
| commandes carte | `.btn-tout-voir` « Revenir à la vue d'e » |  | 4 cartes | 91×44 (zone étendue) | — | 1 | 1,21 | 14,09 | 13 |
| commandes carte | `.maplibregl-ctrl-compass` « Drag to rotate map,  » |  | 4 cartes | 44×44 | — | 1 | 1,36 | — | 13,3 |
| commandes carte | `.maplibregl-ctrl-zoom-in` « Zoom in » |  | 4 cartes | 44×44 | — | — | — | — | 13,3 |
| commandes carte | `.maplibregl-ctrl-zoom-out` « Zoom out » |  | 4 cartes | 44×44 | — | 1 | 1,36 | — | 13,3 |
| bascule | `.btn-vue` « Carte / Filtres » | actif | 4 cartes | 72–118×44 | 6 | 1 | 8,25 | 9,33 | 13 |
| bascule | `.btn-vue` « Filtres / Carte » |  | 4 cartes | 72–87×44 | 6 | 1 | 5,47 | 14,09 | 13 |
| detail-voies | `.btn-retour-fiche` « Retour à la fiche » |  | 4 cartes | 343×44 | 534 | 1 | 1,36 | 14,09 | 13 |
| detail-voies | `.btn-tri-voies` « Position » |  | 4 cartes | 78×30 | 6 | 1 | 1,36 | 9,33 | 12 |
| detail-voies | `.btn-tri-voies.actif` « Cotation » | actif | 4 cartes | 78×30 | 6 | 1 | 9,33 | 9,33 | 12 |
| detail-voies | `.btn-voir-detail-voies` « Voir le détail des voies » |  | 4 cartes | 343×44 | — | 1 | 1,36 | 14,09 | 13 |
| detail-voies | `.maplibregl-popup-close-button` « Close popup » |  | 4 cartes | 44×44 (zone étendue) | 139 | — | — | 20,11 | 20 |
| entete | `<a>` « ← Accueil » |  | 4 cartes | 74×44 (zone étendue) | 190 | — | — | 9,33 | 14 |
| entete | `.btn-preparer` « Préparer la carte po » |  | 4 cartes | 83×44 (zone étendue) | 190 | 1 | 1,36 | 9,33 | 13 |
| fiche | `<a>` « Voir sur Oblyk / Voir sur C2C » |  | 4 cartes | 91–107×20 | 20–22 | — | — | 9,33 | 13 |
| fiche | `.btn-primary` « Itinéraire » |  | 4 cartes | 343×44 | 0–8 | — | fond seul 9,33 | 9,33 | 14 |
| fiche | `.topo-achat` « Acheter ce topo » |  | 4 cartes | 114×20 | 65–87 | — | — | 9,33 | 13 |
| fiche | `.btn-partager` « Partager cette fiche » |  | 4 cartes | 343×20 | 22 | — | — | 9,33 | 13 |
| fiche | `.gps-copie` « Copier les coordonné » |  | 4 cartes | 343×44 | 0–8 | 1 | 1,36 | — | 13,3 |
| fiche | `.lien-secteur` « Les Roches / Arche de Noé » |  | 4 cartes | 46–170×20 | 0–11 | — | — | 9,33 | 14 |
| fiche | `.parking-ligne` « PParking· 35 min à pied / PParking » |  | 4 cartes | 343×44 | 8 | — | — | — | 14 |
| fiche | `.poignee-fiche` « Réduire la fiche » |  | 4 cartes | 90×44 | 52–444 | — | — | — | 13,3 |
| fiche | `<summary>` « 20 secteurs » |  | Dentelles | 343×44 | 2 | — | — | 9,33 | 14 |
| filtres | `.btn-reinitialiser-filtres` « Réinitialiser » | désactivé | 4 cartes | 121×25 | 8 | 1 | 1,36 | 14,09 | 13 |
| filtres | `.btn-reinitialiser-filtres` « Réinitialiser » |  | 4 cartes | 121×25 | 8 | 1 | 1,36 | 14,09 | 13 |
| filtres | `<input type=range>` (curseur de trajet) |  | Drôme+Crozon | 343×44 | 8 | — | natif, voir 3.4 | — | 13,3 |
| filtres | `.case-ensoleillement` « Tous / Couenne » | coché | 4 cartes | 55–88×44 | 6 | 1 | 9,33 | 9,33 | 14 |
| filtres | `.case-ensoleillement` « Couenne / Grande voie » |  | 4 cartes | 55–153×44 | 6 | 1 | 6,19 | 9,33 | 14 |
| filtres | `<select>` (cotation De, à) |  | 4 cartes | 151×32 | 20 | 1 | 1,36 | — | 16 |
| legende | `.btn-epuree` « Simplifier l'afficha » |  | 4 cartes | 68×44 (zone étendue) | — | 1 | 1,36 | 14,09 | 13 |
| page | `<a>` (liens du texte, cartes de l’accueil, pied de page) |  | Accueil, Mentions, Sources, 404 | 41–335×20–103 | 1–604 | — | — | 5,47–8,25 | 12–15 |
| page | `.lien-evitement` « Aller au contenu » |  | 4 cartes | 142×44 | 542–694 | 1 | 8,25 | 9,33 | 16 |
| page | `.source-achat` « Acheter ce topo » |  | Sources | 106×23 | 2–31 | — | — | 8,25 | 15 |
| page | `.maplibregl-popup-close-button` « Close popup » |  | 4 cartes | 44×44 (zone étendue) | 542–694 | — | — | 20,11 | 20 |
| recherche | `.btn-centrer` « Voir le résultat de  » | désactivé | 4 cartes | 55×39 | 6 | 1 | 1,21–1,36 | 14,09 | 14 |
| recherche | `.btn-centrer` « Voir le résultat de  » |  | 4 cartes | 55×39 | 6 | 1 | 1,21 | 14,09 | 14 |
| recherche | `.btn-effacer` « × » |  | 4 cartes | 24×24 | 0 | — | — | 5,47 | 20 |
| recherche | `<input type=search>` (champ de recherche) |  | 4 cartes | 199–282×39 | 0–6 | 1 | 1,21–1,36 | — | 16 |

Éléments sans ligne dans ce tableau : les marqueurs de parking et de gîte (44×44 partout), les libellés de site et de secteur (hauteur 17 à 31 px, exemptés par le dépôt au titre du « contrôle équivalent » de WCAG 2.5.8, voir `tests/parcours/mobile.test.js`) et les trois liens d'attribution OpenStreetMap (MapLibre, 44 px de haut).

### 3.2 Séparations, bordures non interactives et surfaces

| Zone | Élément | Type | Pages | Bordure px | Bordure / fond | Fond propre / fond |
|---|---|---|---|---|---|---|
| detail-voies | `.detail-voie-groupe` | séparation | Crozon+Dentelles+Cassis | 1 (B) | 1,36 | — |
| detail-voies | `<span>` | séparation | 4 cartes | 1 (B) | 1,36 | — |
| detail-voies | `.cat-tag.falaise` | séparation | 4 cartes | 1 (TRBL) | 5,65 | — |
| entete | `header.map-header` | séparation | 4 cartes | 1 (B) | 1,21 | 1,13 |
| fiche | `.fiche-groupe-suivant` | séparation | 4 cartes | 1 (T) | 1,36 | — |
| fiche | `.cat-tag.falaise` | séparation | 4 cartes | 1 (TRBL) | 5,65 | — |
| fiche | `.cat-tag.gite` | séparation | Drôme+Crozon | 1 (TRBL) | 14,09 | — |
| fiche | `.cat-tag.parking` | séparation | 4 cartes | 1 (TRBL) | 9,05 | — |
| fiche | `.histo-case.non-cote` | séparation | Dentelles | 2 (TRBL) | 1,36 | 1 |
| filtres | `.legende-cotation` | séparation | 4 cartes | 1 (T) | 1,36 | — |
| filtres | `.legende-ensoleillement` | séparation | 4 cartes | 1 (T) | 1,36 | — |
| filtres | `.legende-temps` | séparation | Drôme+Crozon | 1 (T) | 1,36 | — |
| legende | `.legende-cercles` | séparation | 4 cartes | 1 (TRBL) | 1,21 | 1,13 |
| legende | `.legende-figure` | séparation | 4 cartes | 1 (T) | 1,36 | — |
| page | `<li>` | séparation | Accueil | 1 (B) | 1,21 | — |
| page | `ul.sortie-list` | séparation | Accueil | 1 (T) | 1,21 | — |
| recherche | `.recherche` | séparation | 4 cartes | 1 (B) | 1,36 | — |
| commandes carte | `details.maplibregl-ctrl.maplibregl-ctrl-attrib.maplibregl-compact` | surface | 4 cartes | — | — | 1,18 |
| commandes carte | `.maplibregl-ctrl.maplibregl-ctrl-group` | surface | 4 cartes | — | — | 1,18 |
| detail-voies | `.maplibregl-popup-content.detail-voies-ouvert` | surface | 4 cartes | — | — | 1,13 |
| detail-voies | `.histo-swatch.couenne` | surface | 4 cartes | — | — | 2,88–3,08 |
| detail-voies | `.histo-swatch.gv` | surface | Crozon+Dentelles | — | — | 9,04–9,66 |
| fiche | `.badge-parking` | surface | 4 cartes | — | — | 5,65 |
| fiche | `.histo-case.couenne` | surface | 4 cartes | — | — | 3,08 |
| fiche | `.histo-case.gv` | surface | Crozon+Dentelles | — | — | 9,66 |
| fiche | `.histo-swatch.couenne` | surface | 4 cartes | — | — | 3,08 |
| fiche | `.histo-swatch.gv` | surface | 4 cartes | — | — | 9,66 |
| fiche | `.topo-page-badge` | surface | Crozon+Dentelles+Cassis | — | — | 1,13 |
| legende | `.dot` | surface | 4 cartes | — | — | 5,65 |
| legende | `.dot.gite` | surface | Drôme+Crozon | — | — | 14,09 |
| legende | `.dot.parking` | surface | 4 cartes | — | — | 5,65 |
| page | `code` | surface | Mentions | — | — | 1,21 |
| page | `<div>` | surface | 4 cartes | — | — | 1,13 |
| page | `.maplibregl-popup-content` | surface | 4 cartes | — | — | 1,13 |

Mesures hors DOM, relevées en pixels ou dans le CSS :

| Élément | Mesure | Source |
|---|---|---|
| Barre de la poignée de la fiche (`::before`, 36×4 px) | `--stone-dark` sur `--paper` : 1,36 | `fiche-mobile.css:75` |
| Anneau des commandes de zoom MapLibre | `rgba(0,0,0,.1)` 2 px, 1,25 sur « terre » | style du composant |
| Marqueurs parking et gîte, bordure blanche | 1,18 contre « terre » ; remplissage 4,99 à 12,46 | `marqueurs.css` |
| Contrôles désactivés (« Voir », « Réinitialiser »), texte et bordure à `opacity: 0,4` | texte 2,33 ; bordure 1,13 | `adaptations.css` |

### 3.3 Textes (hors liens et boutons déjà listés)

| Zone | Élément | Pages | Texte / fond | Police px | Graisse |
|---|---|---|---|---|---|
| attribution | `.maplibregl-ctrl-attrib-inner` | 4 cartes | 21 | 12 | 400 |
| detail-voies | `h3` | 4 cartes | 9,33 | 17 | 700 |
| detail-voies | `.detail-voies-titre` | 4 cartes | 6,19 | 13 | 700 |
| detail-voies | `.detail-voie-groupe` | Crozon+Dentelles+Cassis | 6,19 | 11,2 | 400 |
| detail-voies | `.sous-titre` | 4 cartes | 6,19 | 13 | 400 |
| detail-voies | `<span>` | 4 cartes | 6,19 | 11,2 | 400 |
| detail-voies | `.cat-tag.falaise` | 4 cartes | 5,65 | 12 | 400 |
| detail-voies | `.detail-voie-cotation` | 4 cartes | 5,8–6,19 | 13 | 400 |
| detail-voies | `.detail-voie-hauteur` | Drôme+Dentelles+Cassis | 5,8–6,19 | 12 | 400 |
| detail-voies | `.detail-voie-nom` | 4 cartes | 13,2–14,09 | 13 | 400 |
| detail-voies | `.detail-voie-points` | Drôme+Crozon+Dentelles | 5,8–6,19 | 12 | 400 |
| detail-voies | `.detail-voies-tri-label` | 4 cartes | 6,19 | 11,2 | 400 |
| detail-voies | `text.rose-vents-label` | 4 cartes | 14,09 | 11,2 | 400 |
| detail-voies | `text.rose-vents-label.rose-vents-label-actif` | 4 cartes | 14,09 | 12 | 700 |
| entete | `.titre-court` | 4 cartes | 9,33 | 15 | 600 |
| fiche | `.fiche-groupe-titre` | 4 cartes | 6,19 | 12 | 400 |
| fiche | `h3` | 4 cartes | 9,33 | 17 | 700 |
| fiche | `.sous-titre` | 4 cartes | 6,19 | 13 | 400 |
| fiche | `.topo-reference` | 4 cartes | 6,19 | 14 | 400 |
| fiche | `.badge-site` | 4 cartes | 9,05 | 12 | 600 |
| fiche | `.cat-tag.falaise` | 4 cartes | 5,65 | 12 | 400 |
| fiche | `.cat-tag.gite` | Drôme+Crozon | 14,09 | 12 | 400 |
| fiche | `.cat-tag.parking` | 4 cartes | 9,05 | 12 | 400 |
| fiche | `.col-label` | 4 cartes | 6,19 | 12 | 400 |
| fiche | `.col-valeur` | 4 cartes | 14,09 | 14 | 600 |
| fiche | `.groupe-falaises` | Crozon+Dentelles+Cassis | 14,09 | 14 | 400 |
| fiche | `.histo-cle` | 4 cartes | 6,19 | 12 | 400 |
| fiche | `.histo-label` | 4 cartes | 6,19 | 12 | 400 |
| fiche | `.info-label` | 4 cartes | 6,19 | 14 | 400 |
| fiche | `.info-valeur` | Drôme+Crozon | 14,09 | 14 | 600 |
| fiche | `.legende-titre` | 4 cartes | 6,19 | 12 | 400 |
| fiche | `.nom-falaise` | Dentelles | 9,33 | 12 | 600 |
| fiche | `.separateur` | Drôme+Crozon+Dentelles | 1,36 | 13 | 400 |
| fiche | `.topo-page-badge` | Crozon+Dentelles+Cassis | 12,46 | 12 | 600 |
| fiche | `text.rose-vents-label` | 4 cartes | 14,09 | 11,2 | 400 |
| fiche | `text.rose-vents-label.rose-vents-label-actif` | 4 cartes | 14,09 | 12 | 700 |
| filtres | `.legende-note` | Crozon | 6,19 | 13 | 400 |
| filtres | `.legende-resultat` | 4 cartes | 14,09 | 14 | 400 |
| filtres | `.filtre-temps-valeur` | Drôme+Crozon | 6,19 | 13 | 400 |
| filtres | `.legende-ensoleillement-label` | 4 cartes | 14,09 | 14 | 600 |
| filtres | `.legende-figure-label` | 4 cartes | 14,09 | 14 | 600 |
| legende | `.cle` | 4 cartes | 14,09 | 14 | 400 |
| legende | `.legende-figure-titre` | 4 cartes | 14,09 | 13 | 600 |
| legende | `.legende-note` | 4 cartes | 6,19 | 13 | 400 |
| page | `code` | Mentions | 10,33 | 13 | 400 |
| page | `h1` | Accueil, Mentions, Sources, 404 | 8,25 | 26 | 700 |
| page | `h2` | Mentions | 8,25 | 17 | 700 |
| page | `<li>` | Mentions | 12,46 | 15 | 400 |
| page | `p` | Mentions, Sources | 12,46 | 15 | 400 |
| page | `.note-preparer` | Accueil | 5,47 | 15 | 400 |
| page | `.pied-de-page` | Accueil | 12,46 | 12 | 400 |
| page | `.source-auteur` | Sources | 5,47 | 13 | 400 |
| page | `.source-titre` | Sources | 12,46 | 15 | 600 |
| page | `.tagline` | Accueil, 404 | 5,47 | 15 | 400 |
| page | `.glose` | Accueil | 5,47 | 15 | 400 |
| page | `strong` | Mentions | 12,46 | 15 | 700 |

### 3.4 Contrôle natif : curseur « Trajet depuis le gîte »

Mesuré dans les pixels d'une capture, curseur à mi-course, sur `--paper`. Le rendu natif diffère selon le moteur, le CSS du site ne fixe que `accent-color: --forest`.

| Partie | Chromium | WebKit |
|---|---|---|
| Piste remplie | `#2f4a37`, 9,33 | `#2f4a37`, 9,33 |
| Pouce | `#2f4a37`, 9,33 | **blanc `#ffffff`, 1,04** ; contour le plus foncé `#aeadaa`, 2,15 |
| Piste restante | contour `#b2b2b2`, 2,03 ; remplissage `#efefef`, 1,10 | `#d4d3cf`, 1,43 |
| Boîte tactile | 343×44 | 343×44 |

### 3.5 Pages non publiées

`charte-graphique.html` et `redaction.html` sont mesurées par complétude, mais elles ne sont pas déployées : leurs résultats ne comptent pas dans les décomptes de cet audit. À noter seulement que la charte déborde à 375 px (largeur de défilement 449 px) et que son bouton de démonstration `.btn-centrer` est un bouton natif non stylé (texte noir, bordure 2 px), sans lien avec le bouton du site.

## 4. Éléments sous les seuils (objectifs)

### 4.1 Contraste d'interface sous 3:1

| Élément | Pages | Mesure |
|---|---|---|
| Contour du champ de recherche | 4 cartes | 1,21 (1,36 en vue Filtres) |
| Contour de « Voir » (recherche) | 4 cartes | 1,21 (1,36 en vue Filtres) ; moins encore une fois désactivé (opacité 0,4) |
| Contour de « Préparer » (en-tête) | 4 cartes | 1,36 |
| Contour de « Épurer » (légende) | 4 cartes | 1,36 |
| Contour de « Tout voir » (commandes de la carte) | 4 cartes | 1,21 |
| Contour des listes De / à de cotation | 4 cartes | 1,36 |
| Contour de « Réinitialiser » | 4 cartes | 1,36 ; 1,13 en repos (opacité 0,4) |
| Contour du tri Cotation / Position (état inactif) | 4 cartes | 1,36 |
| Contour de « Voir le détail des voies » | 4 cartes | 1,36 |
| Contour de « Retour à la fiche » | 4 cartes | 1,36 |
| Contour de la copie GPS (et fond `--stone` contre `--paper` : 1,13) | 4 cartes | 1,36 |
| Cadre de la légende de la carte, posé sur le fond de carte (pas d'ombre) | 4 cartes | 1,21 ; fond contre « terre » 1,13 |
| Barre de la poignée de la fiche | 4 cartes | 1,36 |
| Pastille couenne du détail des voies, une ligne sur deux (lignes zébrées), seule marque du type de voie | 4 cartes | 2,88 (53 pastilles sur 107 à 3,08, 54 à 2,88 dans les mesures) |
| Case d'histogramme sans cotation (contour creux de 2 px, porte le sens « non cotée ») | Dentelles | 1,36 |
| Pouce du curseur de trajet | 4 cartes, WebKit | 1,04 (contour 2,15) |
| Piste restante du curseur de trajet | 4 cartes, les deux moteurs | 1,43 (WebKit), 2,03 (Chromium) |
| Séparations entre groupes de filtres (4), sous la recherche, sous l'en-tête, entre groupes de la fiche | 4 cartes | 1,21 à 1,36 |
| Séparateur « · » entre actions secondaires de la fiche (texte en `--stone-dark`) | Drôme, Crozon, Dentelles | 1,36 |

Les séparations et le séparateur « · » sont décoratifs au sens de WCAG 1.4.11 : ils ne sont pas obligatoires. Ils comptent ici parce que la question posée porte sur les séparations. Les contours de boutons, le curseur et la poignée sont des composants à identifier, donc soumis au seuil.

Exemptés par WCAG (composant désactivé) mais mesurés : « Voir » et « Réinitialiser » désactivés, texte à 2,33:1, contour à 1,13:1. Ils occupent un emplacement fixe de la vue Filtres.

### 4.2 Cible tactile sous 44 px

| Élément | Pages | Cible |
|---|---|---|
| Liens de secteurs d'une fiche de parking (`.lien-secteur`) | 4 cartes | 46 à 170 × 20 |
| « Voir sur Oblyk », « Voir sur C2C » | 4 cartes | 91 à 107 × 20 |
| « Acheter ce topo » (fiche) | 4 cartes | 114 × 20 |
| « Partager cette fiche » | 4 cartes | 343 × 20 |
| « × » d'effacement de la recherche | 4 cartes | 24 × 24 |
| « Réinitialiser » | 4 cartes | 121 × 25 |
| Tri Cotation / Position | 4 cartes | 78 × 30 |
| Listes De / à de cotation | 4 cartes | 151 × 32 (Chromium), 151 × 35 (WebKit) |
| Champ de recherche et « Voir » | 4 cartes | 199 à 282 × 39 ; 55 × 39 |
| Liens des mentions légales (3) | Mentions | 95 à 237 × 20 |
| « Acheter ce topo » (sources) | Sources | 106 × 23 |
| Lien « Sources » du pied de page de l'accueil | Accueil | 41 × 44 (largeur seule) |

Cause identifiée pour les listes de cotation : `legende-filtres.css:127` pose `min-height: 44px` sur pointeur grossier, puis `adaptations.css:58` (chargée après, même spécificité) pose `min-height: 32px` sans condition, et gagne.

Le dépôt s'impose 44 px « partout où une action est cliquable » (`docs/regles.md`). Son test de cibles (`mobile.test.js`) mesure l'accueil, la 404 et les pages carte sans fiche ouverte, avec un plancher de 24 px : aucun des composants de la fiche n'est couvert, ni les cibles entre 24 et 43 px.

### 4.3 Écart entre cibles sous 8 px

| Paire | Écart |
|---|---|
| Pastilles de filtre entre elles (type de voie, style, ensoleillement) | 6 |
| « Carte » et « Filtres » (bascule) | 6 |
| « Cotation » et « Position » (tri) | 6 |
| Champ de recherche et « Voir » | 6 |
| Liens de secteurs en ligne dans une fiche de parking | 0 à 1 entre lignes qui se suivent, 11 au plus |
| Liens de la page Sources entre une source et son lien « Acheter ce topo » | 2 |
| Liens de la page Mentions légales | 3 |
| Cartes de lieux de l'accueil (lignes pleine largeur de 103 px de haut, séparées par un filet) | 1 |

Les pastilles de la bascule, du tri et des filtres forment des groupes : une pastille serrée est lisible comme un groupe. Le risque porte sur le doigt (frapper la voisine), pas sur la lecture.

### 4.4 Texte sous 4,5:1 et bordures sous 1 px

Aucun texte lisible n'est sous 4,5:1. Le plus bas est 5,47:1 (`--muted` sur `--stone`), hors séparateur décoratif « · » à 1,36:1.

Aucune bordure n'est sous 1 px (le plus fin des tracés est 1 px, à l'écran 2 ou 3 pixels physiques selon l'appareil).

## 5. Conforme au WCAG, sous la cible terrain

| Élément | Mesure | Cible |
|---|---|---|
| Cases de l'histogramme et pastilles « couenne » de la fiche | 3,08 | 4,5 |
| Bordure des pastilles de filtre (`--muted`) | 6,19 | 4,5 : atteinte |
| Bordure de la bascule Carte / Filtres | 5,47 | 4,5 : atteinte |
| Texte `--muted` sur `--paper` : sous-titres, libellés de colonne, notes de légende, titres d'histogramme, libellé de tri, valeurs de temps | 6,19 | 7 |
| Texte `--muted` sur `--stone` : accroche de l'accueil, note « Préparer », auteurs des sources, « × » | 5,47 | 7 |
| Étiquette « Secteur » (`--clay` sur `--paper`) | 5,65 | 7 |
| « P » de parking, blanc sur `--teal` | 5,65 | 7 |
| Libellés de secteur sur la carte (`--muted` sur voile) | 5,93 à 6,08 | 7 |
| Texte `--ink`, `--forest`, `--teal-dark` | 9,05 à 14,09 | 7 : atteinte |

Le jeton `--muted` est le seul qui satisfait les deux cibles pour un contour (6,19:1 sur `--paper`, 5,47:1 sur `--stone`). Pour le texte, `#4a4f48` donnerait 8,03:1 sur `--paper` et 7,10:1 sur `--stone`.

La couleur du remplissage « couenne » des cercles de la carte (2,88:1 sur la terre, 1,90:1 sur l'eau) a été traitée par un contour sombre : voir la section 8 de l'audit précédent. Les cercles ne sont pas remesurés ici, parce que la carte est un canevas sans DOM.

## 6. Conforme partout, mais pouvant paraître flou (subjectif)

Ce qui suit passe tous les seuils de la section 2 et n'a pas été jugé par des utilisateurs. Ce sont des hypothèses classées par vraisemblance. Rien n'est corrigé sans validation.

| Élément | Mesure | Hypothèse |
|---|---|---|
| Pastilles de filtre non cochées | bordure 6,19, 1 px, fond `--paper` sur `--paper`, écart 6 px | **Écran et lumière.** Un contour de 1 px sans remplissage se lit comme un cadre fin. En plein jour (modèle `v` = 0,15) il tombe à 3,70:1, près du seuil de 3:1. L'état coché (9,33) se distingue par le fond plein, l'état non coché seulement par ce trait. |
| Texte `--muted` de 11,2 à 13 px, en police à chasse fixe | 5,47 à 6,19 | **Lumière et fatigue.** Petits corps, trait fin, contraste moyen. En plein jour (`v` = 0,15) 3,70:1. Concerne les libellés de colonne, le tri, les notes. |
| Libellés de carte sur voile | 5,93 à 6,08 | **Lumière.** Texte `--muted` sur un voile de 65 à 85 % posé sur un fond de carte qui change : le fond réel n'est pas constant. |
| Bordure `--muted` de la bascule Carte / Filtres | 5,47 / 6,19 | **Écran.** Flotte sur la carte, sans remplissage pour l'état inactif. Une ombre de 18 % la double. |
| Fond `--paper` de la feuille basse contre la carte | 1,13, ombre à 25 % | **Lumière.** La feuille se détache de la carte par l'ombre seule, qui se perd en plein soleil. |

Aucun de ces éléments n'est sous un seuil. Les rapports de la colonne « Hypothèse » (comme 3,70:1) sont issus du modèle de reflet de la section 2, non d'une mesure sur appareil.

## 7. Incohérences entre zones

| # | Comparaison | Mesure A | Mesure B |
|---|---|---|---|
| I1 | Contraste, même vue Filtres : pastille de filtre contre liste de cotation, contre filet de groupe | pastille 6,19 | liste 1,36 ; filet 1,36 |
| I2 | Contraste, même écran Carte : bascule Carte / Filtres contre « Épurer » et « Préparer » | bascule 5,47 | « Épurer » 1,36 ; « Préparer » 1,36 |
| I3 | Contraste, même mécanisme (bascule à deux états) : tri des voies contre bascule Carte / Filtres | tri 1,36 (inactif), 9,33 (actif) | bascule 5,47 (inactif), 8,25 (actif) |
| I4 | Contraste, champ de saisie : recherche contre pastilles | recherche 1,21 à 1,36 | pastille 6,19 |
| I5 | Cible, en-tête contre vue Filtres : « Préparer » et « ← Accueil » (zone étendue) contre « Réinitialiser » | 44 | 25 |
| I6 | Cible, même ligne de formulaire : liste de cotation contre pastilles du groupe voisin | 32 (Chromium), 35 (WebKit) | 44 |
| I7 | Cible, une même fiche : « Itinéraire », copie GPS, ligne de parking, poignée contre liens de secteurs, « Voir sur Oblyk », « Partager » | 44 | 20 |
| I8 | Cible, recherche : champ et « Voir » contre le reste du panneau | 39 | 44 |
| I9 | Cible, pages statiques : lien de l'accueil (`.home p a`, règle tactile existante) contre liens des mentions et des sources | 44 | 20 à 23 |
| I10 | Épaisseur, même type (case d'histogramme) : « non cotée » contre cases couenne et gv | 2 px, contour creux à 1,36 | remplissage plein, 3,08 et 9,66 |
| I11 | Écart, pastilles d'un même groupe contre lignes de la fiche | 6 | 8 |
| I12 | Langage de contour sur la carte : cercles de secteurs contre marqueurs parking et gîte | contour `--ink`, 13,21 sur terre | bordure blanche, 1,18 |
| I13 | Contrôle natif, deux moteurs : curseur de trajet | Chromium : pouce 9,33 | WebKit : pouce 1,04 |
| I14 | Affordance de la feuille : poignée contre croix de fermeture et libellé « Réduire » | poignée 1,36 | libellé 6,19, croix 20,11 |

Aucune incohérence entre les quatre pages carte, ni entre Chromium et WebKit en dehors de I6 et I13.

Sur l'épaisseur : tous les contours de contrôle font 1 px, y compris les pastilles de filtre. L'écart porte sur la couleur, l'épaisseur est la même partout. Épaissir un contour à 1,36:1 ne le rendrait pas visible : un contour de 2 px reste à 1,36:1 (cas I10).

## 8. Recommandations

Classées par bénéfice sur effort. Rien n'est implémenté.

1. **Un filet de contrôle unique à 4,5:1 ou plus, appliqué à tous les contrôles à contour (bénéfice élevé, effort faible).** Les pastilles de filtre et la bascule utilisent déjà `--muted`. Poser `--muted` (ou un jeton `--filet-controle` qui le référence) sur les 11 autres contours : champ de recherche, « Voir », « Préparer », « Épurer », « Tout voir », listes De / à, « Réinitialiser », tri des voies, « Voir le détail des voies », « Retour à la fiche », copie GPS. Corrige I1 à I4 et la plus grande part de la section 4.1. Réserver `--stone-dark` aux filets de séparation décoratifs. À valider à l'œil : onze contours sombres ensemble pèsent plus que onze contours clairs, notamment dans l'en-tête.
2. **Corriger les cibles qui peuvent l'être sans changer la mise en page (bénéfice élevé, effort faible à moyen).** Retirer ou conditionner `min-height: 32px` de `adaptations.css:58` pour que la règle de 44 px s'applique aux listes de cotation. Ajouter une règle `(pointer: coarse)` à « Réinitialiser », au champ de recherche et à « Voir » (39 → 44), au tri des voies (30 → 44) et une zone étendue (`::after`) au « × » de la recherche (24 → 44). Puis décider pour les liens de texte de la fiche : « Voir sur Oblyk / C2C », « Partager », « Acheter ce topo », liens de secteurs. Ce dernier cas est plus délicat, parce que la liste est en flux et se replie ; c'est la correction à discuter avant de coder. Élargir enfin le test `mobile.test.js` pour ouvrir une fiche et utiliser le seuil de 44 px, sans quoi la règle du dépôt reste non vérifiée.
3. **Rendre le curseur de trajet identique dans les deux moteurs (bénéfice élevé pour iPhone, effort faible).** Styler explicitement le pouce (`::-webkit-slider-thumb`, `::-moz-range-thumb`) en `--forest`, et la piste restante en `--muted` ou à tout le moins à un gris à 3:1. Les navigateurs d'iPhone reposent pour l'essentiel sur WebKit : l'écart de I13 y est la règle.
4. **Poignée de la fiche, case « non cotée », pastille couenne du détail (bénéfice moyen, effort très faible à faible).** Barre de la poignée en `--muted`, contour de `.histo-case.non-cote` en `--muted`. Corrige I14 et I10. Pour la pastille couenne sur lignes zébrées (2,88:1), le jeton `--couenne` n'a pas de marge (tableau F de l'audit précédent) : un contour fin `--ink` autour du carré, comme sur les cercles de la carte, ou une zébrure absente sous cette cellule. À arbitrer.
5. **Écart de 8 px entre pastilles (bénéfice faible à moyen, effort très faible, à valider).** `gap: 6px` à `8px` sur les pastilles de filtre, la bascule, le tri et le champ de recherche. Le panneau de filtres défile : l'impact sur la hauteur est de quelques pixels par ligne, à vérifier sur Dentelles et Cassis qui ont le plus de pastilles.

Non retenu pour l'instant, à arbitrer : assombrir `--muted` à `#4a4f48` pour atteindre 7:1 pour tout le texte secondaire. Le bénéfice en plein soleil est réel, mais le changement touche toute la page et altère la hiérarchie visuelle `--ink` / `--muted` ; à décider avec une mesure sur le terrain.

## 9. Ce qu'il ne faut pas changer

- **Les pastilles de filtre** (`.case-ensoleillement`) : contour `--muted` 6,19:1, cible 44 px, remplissage plein quand cochée (9,33:1). C'est le modèle à reproduire ailleurs.
- **La bascule Carte / Filtres** : contour 5,47:1, cible 44 px, ombre légère, état actif lisible.
- **Les cibles de l'en-tête** : 44 px obtenus par un `::after` transparent, sans changer la hauteur de l'en-tête dont dépend le calage de la carte. Le procédé est bon.
- **Le bouton primaire** « Itinéraire » : remplissage `--forest` 9,33:1, 44 px, sans contour.
- **Le texte `--ink`, `--forest` et `--teal-dark`** : 9,05 à 14,09:1, AAA.
- **Les marqueurs de parking et de gîte** : 44 px, forme et couleur, ils passent.
- **La cohérence des quatre pages carte** : mêmes feuilles de style, mêmes mesures. Un correctif de feuille agira partout.
- **Les libellés de site et de secteur** : exemptés de la règle des 44 px pour ne pas capter les clics des falaises, exception documentée dans le CSS et le test.
- **L'histogramme couenne / grande voie** : valeur et teinte différentes (3,08 et 9,66:1), robuste au daltonisme. Le seul point sous les seuils est la case « non cotée ».

## 10. Écarts entre Chromium et WebKit

171 signatures d'éléments mesurées dans chaque moteur, 167 identiques (contrastes à 0,03 près, tailles à 1 px près).

| Élément | Chromium | WebKit |
|---|---|---|
| Curseur de trajet : pouce | forest, 9,33 | blanc, 1,04 |
| Curseur de trajet : piste restante | 2,03 | 1,43 |
| `<select>` de cotation | 32 px de haut | 35 px |
| Croix de fermeture de la fiche (`maplibregl-popup-close-button`) | glyphe 20,11:1 | glyphe 12,28:1 (couleur de texte par défaut du navigateur) |
| `.btn-centrer` de la charte (non publiée) | bouton natif noir | bouton natif gris |

WebKit s'exécute ici sur Windows (build Playwright). Un iPhone réel peut différer sur les contrôles natifs (curseur, liste déroulante, rendu des polices).

## 11. Limites

- **Pas de test avec des grimpeurs, pas de mesure de lisibilité en plein soleil.** La section 6 et le modèle de reflet sont des hypothèses. Seule une mesure sur appareil, en extérieur, les confirmerait.
- **Le canevas de la carte n'est pas dans le DOM.** Les cercles de secteurs, les routes, les fonds et leurs variations sont hors de cette mesure ; les valeurs de fond « terre » viennent de l'audit précédent.
- **Contrastes calculés sur les couleurs calculées du DOM**, pas sur des pixels, sauf le curseur natif. L'anti-crénelage, les gradients, les images et les ombres ne sont pas modélisés. Les ombres sont listées mais pas converties en contraste.
- **Un seul facteur de largeur (375 px).** La bascule à 640 px, les largeurs inférieures et les tailles de police agrandies par l'utilisateur ne sont pas mesurées.
- **États non couverts** : survol, appui, focus au clavier (sauf deux contours de focus de 2 px constatés sur le champ et la poignée), mode sombre, contraste renforcé, texte agrandi.
- **Le gîte** n'existe que pour la Drôme et Crozon : les fiches de gîte de Dentelles et de Cassis n'ont pas été mesurées.
- **Marqueurs** : les écarts entre marqueurs ne sont pas rapportés (densité des données, pas de l'interface).
- **Écart entre boîtes visibles** : les zones étendues par `::after` ne sont pas comptées dans les écarts.
- **WebKit sur Windows**, pas sur iOS (voir la section 10).
- **Le script de mesure n'est pas versionné.** Il vit hors dépôt (dossier temporaire de la session) pour respecter la consigne « aucun fichier modifié ». Il peut être ajouté à `outils/` si l'on veut rejouer l'audit après correction.

## 12. Suites données

Corrections du 2 décembre 2026, un commit par recommandation, tests statiques et de parcours verts à chaque étape (statique de 151 à 152 tests, parcours de 107 à 129). Les sections 1 à 11 ci-dessus n'ont pas été réécrites : elles restent l'état d'avant.

### 12.1 Recommandations retenues

La demande de correction reprend les recommandations 1 à 4 de la section 8, puis la piste « non retenu » du texte secondaire, devenue la 5e. La recommandation 5 de la section 8 (écart de 8 px entre pastilles) n'a pas été traitée.

| Reco | Constat visé | Correction | Commit |
|---|---|---|---|
| 1 | 11 familles de contrôles à contour à 1,21-1,36:1 | `border: 1px solid var(--muted)` à la place de `--stone-dark` sur `.btn-preparer`, `.btn-epuree`, `.btn-tout-voir`, `.btn-reinitialiser-filtres`, `.btn-voir-detail-voies`, `.btn-retour-fiche` (recette commune de `controles.css`), le champ de recherche et « Voir » (`mise-en-page.css`), les listes De / à (`adaptations.css`), le tri des voies (`detail-voies.css`) et la copie GPS (`fiche-actions.css`). Même filet que les pastilles de filtre et la bascule. Épaisseur et tailles inchangées. | `fd31e43` |
| 2 | 12 familles de cibles à 20-39 px | Règles `@media (pointer: coarse)` : `min-height: 44px` sur le champ de recherche, « Voir », « Réinitialiser », le tri des voies, les liens de secteurs, « Voir sur Oblyk / C2C », « Acheter ce topo », « Partager » et le lien d'achat de `sources.html` ; « × » de recherche agrandi à 44×44 ; largeur minimale de 44 px aux liens de l'accueil. Les listes de cotation : la règle tactile de `legende-filtres.css` était écrasée par le `min-height: 32px` de `adaptations.css`, chargée après. La règle morte est retirée, la règle tactile est posée dans `adaptations.css`, après la règle de base. | `61bdaa1` |
| 3 | Pouce blanc du curseur sous WebKit, piste restante à 1,43 et 2,03:1 | Le curseur est dessiné par la feuille de style (`appearance: none`, pseudo-éléments WebKit et Firefox) : pouce `--forest`, piste bordée de `--muted`, partie réglée en `--forest`. `filtres.js` pose `--part` (0 à 1) pour la partie réglée. | `b880e8e` |
| 4 | Pastille couenne à 2,88:1 sur les lignes zébrées | `box-shadow: 0 0 0 1px var(--ink)` sur `.detail-voie .histo-swatch` : contour sombre de 1 px sur les repères du détail des voies, lignes zébrées et unies. Le jeton `--couenne` ne bouge pas. | `c444ed1` |
| 5 | Texte secondaire à 6,19 et 5,47:1, sous le 7:1 visé en plein soleil | `--muted` passe de `#5a6058` à `#4a4f48`. | `364fd49` |

Tests ajoutés dans `tests/parcours/visibilite.test.js`, sur Chromium, Firefox et WebKit : contour des contrôles (4,5:1 minimum, mesuré dans la carte, les filtres, une fiche et le détail des voies), cibles de 44 px (carte, recherche saisie, filtres, fiche de secteur, détail des voies, fiche de parking, pages statiques), curseur lu dans les pixels d'une capture, repère couenne lu dans les pixels sur une ligne zébrée et une ligne unie, texte en `--muted` à 7:1 contre son fond réel. Chaque test a été vérifié en échec sur les feuilles d'avant. Un test statique vérifie que `--muted` atteint 7:1 sur `--paper` et sur `--stone`. Le test statique des cibles tactiles (`la cible tactile de 44 px est garantie sur pointeur grossier`) lisait le premier bloc `@media (pointer: coarse)` de l'ensemble des feuilles : ce premier bloc a changé de place, il lit désormais tous les blocs.

### 12.2 Mesures avant et après

Page Drôme, 375 px, mêmes valeurs sur Chromium et sur WebKit sauf mention. « Avant » : mesures de la section 3. « Après » : même script, une fois les cinq commits posés. Les quatre pages carte partagent les mêmes feuilles de style, l'ensemble des pages a été remesuré après correction (mêmes valeurs).

Contour des contrôles contre leur fond (cible terrain : 4,5:1) :

| Famille | Avant | Après |
|---|---|---|
| Champ de recherche | 1,21 (Carte), 1,36 (Filtres) | 7,10 (Carte), 8,03 (Filtres) |
| « Voir » | 1,21 (Carte), 1,36 (Filtres) | 7,10 (Carte), 8,03 (Filtres) |
| « Préparer » | 1,36 | 8,03 |
| « Épurer » | 1,36 | 8,03 |
| « Tout voir » | 1,21 | 7,10 |
| Listes De / à | 1,36 | 8,03 |
| « Réinitialiser » | 1,36 | 8,03 |
| Tri des voies, état inactif | 1,36 | 8,03 |
| « Voir le détail des voies » | 1,36 | 8,03 |
| « Retour à la fiche » | 1,36 | 8,03 |
| Copie GPS | 1,36 | 8,03 |
| Pastille de filtre (déjà corrigée) | 6,19 | 8,03 |
| Bascule Carte / Filtres (déjà corrigée) | 5,47 | 7,10 |

Cibles tactiles (px, largeur × hauteur) :

| Famille | Avant | Après |
|---|---|---|
| Liens de secteurs d'une fiche de parking | 46 à 170 × 20 | × 44 |
| « Voir sur Oblyk », « Voir sur C2C » | 107 × 20, 91 × 20 | × 44 |
| « Acheter ce topo » (fiche) | 114 × 20 | 114 × 44 |
| « Partager cette fiche » | 343 × 20 | 343 × 44 |
| « × » de la recherche | 24 × 24 | 44 × 44 |
| « Réinitialiser » | 121 × 25 | 121 × 44 |
| Tri Cotation / Position | 78 × 30 | 78 × 44 |
| Listes De / à | 151 × 32 (Chromium), 151 × 35 (WebKit) | 151 × 44 |
| Champ de recherche | 199 à 282 × 39 | × 44 |
| « Voir » | 55 × 39 | 55 × 44 |
| « Acheter ce topo » (sources) | 106 × 23 | × 44 |
| Lien « Sources » du pied de page de l'accueil | 41 × 44 | 44 × 44 |

Curseur « Trajet depuis le gîte », pixels d'une capture à mi-course sur `--paper` :

| Partie | Avant, Chromium | Avant, WebKit | Après, Chromium et WebKit |
|---|---|---|---|
| Pouce | 9,33 | 1,04 (contour 2,15) | 9,33 |
| Piste restante | 2,03 | 1,43 | 8,03 (6,19 au commit de la reco 3, avant que `--muted` soit foncé) |

Repère couenne du détail des voies, fond contre repère ou contour :

| Ligne | Avant | Après |
|---|---|---|
| Unie (fond `--paper`) | 3,08 | contour `--ink` : 14,09 |
| Zébrée (fond `--paper` à 97 %) | 2,88 | contour `--ink` : 13,20 |

Texte secondaire, `--muted` contre son fond :

| Texte | Avant | Après |
|---|---|---|
| Sur `--paper` (sous-titres, libellés de fiche, notes de légende, valeur du curseur, légende de l'histogramme) | 6,19 | 8,03 |
| Sur ligne zébrée (cotation, points, hauteur du détail des voies) | 5,80 à 6,19 | 7,52 à 8,03 |
| Sur `--stone` (accroche de l'accueil, note « Préparer », auteurs des sources, « × ») | 5,47 | 7,10 |
| Libellé de site sur la carte (voile à 85 %) | 6,08 | 7,89 |
| Libellé de secteur sur la carte (voile à 65 %) | 5,93 | 7,70 |

Après correction, sur l'ensemble des pages publiées et des états mesurés, les contours de contrôle sous 3:1 se réduisent aux séparations internes des commandes de zoom et de la boussole de MapLibre (1,36), les cibles sous 44 px aux trois liens placés dans une phrase des mentions légales, et le texte sous 7:1 à trois étiquettes à 5,65:1 (voir 12.3).

### 12.3 Écarts et dette

- **`--muted` sert aussi de filet.** En le fonçant, les contours des pastilles de filtre et de la bascule, déjà corrigés, passent de 6,19 et 5,47 à 8,03 et 7,10:1. Les onze contours de la reco 1 sont donc plus marqués que la section 8 ne l'annonçait. À valider à l'œil sur téléphone, l'en-tête en particulier.
- **Liens dans une phrase.** Les trois liens de la liste des mentions légales (95 à 237 × 20) et les liens d'auteur de `sources.html` restent à la hauteur de leur ligne : WCAG 2.5.5 exempte les liens placés dans une phrase, et 44 px les ferait déborder sur les lignes voisines. Le test les exempte de la même façon.
- **Commandes MapLibre.** Les séparations entre le zoom, la boussole et leur cadre (1,36:1, anneau à 10 % de noir) viennent de la feuille de MapLibre, copiée telle quelle dans `assets/vendor/`. Non modifiées.
- **Étiquettes à 5,65:1.** « Secteur » (`--clay` sur `--paper`) et le « P » de parking (blanc sur `--teal`) sont conformes AA, sous le 7:1 visé. Non traités : elles relèvent des teintes de données (`--clay`, `--teal`).
- **Marques sans contour.** Les cases de l'histogramme et sa légende gardent leur ocre nu (3,08:1 sur `--paper`), sans le contour posé sur les repères du détail des voies. Le repère `gv` (`#5c3a21`) se confond avec son contour `--ink` (1,46:1 entre eux), il reste à 9,66:1 contre le fond.
- **Poignée de la fiche et case « non cotée ».** Barre de poignée et contour creux à 1,36:1 : non traités, la demande de correction ne les couvrait pas (section 8, recommandation 4 de l'audit).
- **Écart de 8 px entre pastilles.** Non traité (recommandation 5 de la section 8).
- **Curseur.** Son aspect change sous Chromium : la piste n'a plus le rendu natif. La partie réglée passe par `--part`, posée par `filtres.js` à l'initialisation, à la réinitialisation et à chaque déplacement ; Firefox n'utilise pas son pseudo-élément de progression, la même feuille de style sert aux trois moteurs. Le test lit le pouce et la piste restante, pas la partie réglée.
- **Zone étendue du « × ».** Le « × » de recherche devient un bouton de 44 × 44, sans zone étendue par `::after` (le bouton déborderait sur « Voir » de 4 px). Sa pastille d'appui est donc un disque de 44 px dans un champ de 44 px.
- **Les `!important`.** Toujours 34 dans les feuilles, aucun ajouté ni retiré.
- **Test des cibles de `mobile.test.js`.** Il garde son plancher de 24 px sans fiche ouverte. La vérification à 44 px sur les fiches vit dans `visibilite.test.js`.
- **Firefox.** Les tests couvrent les trois moteurs, les mesures avant et après de 12.2 ne portent que sur Chromium et WebKit (les seuls de l'audit).

### 12.4 Nouveau constat, non corrigé : couleur du texte d'aide du champ de recherche

La couleur du texte d'aide (`::placeholder`) du champ de recherche n'est fixée par aucune feuille du site, et diffère par moteur, contre `--paper` : Chromium `#757575`, 4,41:1 ; Firefox `--ink` à 54 %, environ 3,4:1 ; WebKit `#a9a9a9`, 2,25:1. C'est un texte qui disparaît à la saisie, donc moins critique, mais il ne tient pas le seuil AA de 4,5:1 sur Firefox et WebKit, donc sur la plupart des téléphones. À corriger par `::placeholder { color: var(--muted); opacity: 1 }`, après validation : le texte d'aide serait aussi sombre qu'un texte saisi.

### 12.5 Limites

- Les mesures restent faites sur des styles calculés ou, pour le curseur et le repère couenne, sur des pixels de capture. Aucune mesure sur appareil réel, en extérieur.
- WebKit s'exécute sur Windows. Un iPhone réel peut différer sur les contrôles natifs, y compris le rendu du curseur dessiné ici.
- La charte graphique (non publiée) n'a pas été mise à jour au-delà de la phrase sur `--muted`.

