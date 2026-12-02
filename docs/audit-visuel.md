# Audit visuel : sémiologie graphique, dataviz, couleurs, cohérence

Audit en lecture seule du 2 décembre 2026. Les sections 1 à 7 décrivent le site tel qu'il était au moment de l'audit, avant toute correction. La section 8, « Suites données », dit ce qui a été corrigé, avec les commits, les mesures avant et après, les écarts et les limites.

Périmètre : carte MapLibre (cercles de secteurs, parkings, gîte, libellés), légende et filtres, fiche de secteur (popup et feuille mobile), histogramme des cotations, détail des voies, rose des vents. Fichiers lus : `assets/css/*.css`, `assets/style.css`, `assets/js/symboles.js`, `couche-falaises.js`, `histogramme.js`, `popups.js`, `navigation.js`, `hors-ligne.js`, `charte-graphique.html`. Fond de carte : style `positron` d'OpenFreeMap, dont les couleurs ont été relevées dans le JSON du style.

## Synthèse

Le système est cohérent et mieux fondé que la moyenne : une variable visuelle par propriété, des redondances voulues pour l'accessibilité, une légende dynamique, des contrastes de texte tous conformes AA. Les défauts réels sont peu nombreux et localisés.

1. Le mode « Couenne » de la carte ne passe pas le seuil de 3:1 contre le fond de carte (2,88:1 sur la terre, 1,90:1 sur l'eau). Le jeton `--couenne` a été calibré contre `--paper` (la fiche), pas contre le fond sur lequel les cercles sont posés.
2. Hors vue rapprochée, la pastille « Secteurs » de la légende garde la couleur du mode alors que la carte affiche tous les cercles en `--clay`.
3. Les bordures des cases de filtre (`--stone-dark` sur `--paper`) font 1,36:1.
4. La cotation, propriété la plus utile à un grimpeur, n'a aucune variable visuelle sur la carte. C'est un choix documenté (l'ancien mode « voies par cotation » a été retiré), signalé ici comme sous-utilisation, sans urgence.
5. Quelques détails d'hygiène : un commentaire périmé dans `tokens.css`, un jeton au nom devenu trompeur, des tailles de police de 10 et 11 px hors échelle.

## 1. Ce que le site encode

| Propriété | Variable visuelle | Où | Modalités |
|---|---|---|---|
| Position du secteur, du parking, du gîte | x, y | carte | continu |
| Nombre de voies du secteur | taille (rayon) | cercles de la carte, repères de légende | 7 à 26 px, exposant de Flannery 0,5716 |
| Type de voie (mode de la carte) | teinte | cercles, pastille « Secteurs », cases de l'histogramme | tous `--clay`, couenne `--couenne`, grande voie `--gv` |
| Catégorie d'objet (secteur, parking, gîte) | forme, doublée d'une teinte | marqueurs, légende, étiquette de fiche | rond clay, carré teal, losange ink |
| Secteur écarté par un filtre | opacité | cercles de la carte | 1 ou 0,25 |
| Niveau hiérarchique du toponyme | taille, graisse, casse, opacité du fond | étiquettes de site et de secteur | 2 niveaux |
| Cotation (fiche) | position x, ordonnée par cotation, 1 case = 1 voie | histogramme | une colonne par cotation présente |
| Type de voie (fiche) | teinte et valeur | cases de l'histogramme, carré du détail des voies | couenne, grande voie |
| Orientation du secteur | orientation, 8 pointes | rose des vents de la fiche | 8 |
| Style d'escalade, ensoleillement, trajet depuis le gîte | aucune variable graphique | filtres seulement | filtre |

## 2. Audit sémiologique (Bertin)

### 2.1 Variable par variable

**Position.** Correcte et inutilisée pour autre chose que la géographie.

**Taille (nombre de voies).** Pertinente : une grandeur quantitative se lit par la taille. Lisible : 14 à 52 px de diamètre, repères 1 / médiane / max dans la légende, cercles de légende dessinés au même rayon que ceux de la carte (`calculerRayon`). Les cercles sont triés par valeur décroissante, le plus petit est peint au-dessus, ce qui évite qu'un grand cercle masque un petit. Réserve : le rayon est affine (`RAYON_MIN + (RAYON_MAX - RAYON_MIN) * (v/max)^0,5716`). Avec un plancher à 7 px, un secteur à 1 voie et un secteur à 300 voies diffèrent d'un facteur 300 en valeur et d'un facteur 11 environ en surface. Le lecteur qui compare des aires à l'œil sous-estime donc les écarts, et seule la légende le corrige. L'échelle est assumée et la légende la compense honnêtement. Le commentaire de `symboles.js` (« rayon proportionnel à la valeur, donc à la surface ») décrit un autre calcul que celui du code.

**Teinte.** Pertinente pour une variable nominale (type de voie, catégorie d'objet). Voir 2.3 pour la lisibilité, qui est le point faible de la carte.

**Valeur (clair/foncé).** Utilisée sans être nommée : `--couenne` (L\* 60), `--clay` (L\* 42), `--gv` (L\* 28). Dans l'histogramme, couenne et grande voie diffèrent à la fois par la teinte et par la valeur. C'est la bonne construction : la distinction survit au niveau de gris (luma 139 contre 63) et aux trois types de daltonisme (ΔE 44 à 47, voir tableau D).

**Forme.** Rond (secteur), carré (parking), losange (gîte). Pertinente pour une variable nominale, et c'est la seule dimension qui ne change jamais de sens selon le mode actif. Le choix est argumenté dans le CSS.

**Orientation.** La rose des vents code l'orientation du secteur par une variable qui porte exactement ce sens. Pointes actives en `--ink`, inactives en `--rose-pointe` à 55 % d'opacité (1,20:1 sur `--paper`, volontairement effacées).

**Texture.** Inutilisée. Rien ne la réclame.

**Opacité (variante de la valeur).** Le filtre ramène les secteurs écartés à 25 % d'opacité. Perception sélective bien servie : on isole ce qui reste, sans le déplacer.

### 2.2 Les trois propriétés perceptives

- **Sélective** (isoler une catégorie) : oui pour le type de voie en mode « Couenne » ou « Grande voie » sur la fiche, oui pour les catégories d'objet (forme). Sur la carte, la sélection par teinte en mode « Couenne » est fragile à cause du contraste (voir 2.3).
- **Associative** (regrouper) : oui. Tous les cercles d'un même mode partagent une teinte, tous les carrés teal sont des parkings.
- **Ordonnée** (trier) : oui pour la taille. L'histogramme range les colonnes par cotation croissante.

### 2.3 Lisibilité des teintes sur la carte

La teinte de chaque cercle est posée sur le fond `positron`, pas sur `--paper`. Mesures (tableau C) :

| Cercle | sur terre | sur eau | sur parc |
|---|---|---|---|
| tous (`--clay`) | 5,30 | 3,49 | 4,82 |
| couenne (`--couenne`) | **2,88** | **1,90** | **2,62** |
| grande voie (`--gv`) | 9,05 | | |

Le halo blanc que MapLibre dessine autour des cercles (`circle-stroke-color: '#ffffff'`) fait 1,11:1 contre la terre : il sépare les cercles qui se chevauchent, mais ne délimite rien contre le fond. Le commentaire du jeton `--couenne` établit 3,08:1 sur `--paper`, ce qui est exact pour la fiche et pour l'histogramme, mais ne vaut pas pour la carte.

### 2.4 Surcharge et sous-utilisation

- **Pas de surcharge.** Trois teintes de données, plus teal et ink pour les deux autres catégories. Cinq modalités de teinte au total, sous le seuil de confusion habituel.
- **Sous-utilisation de la cotation.** Aucune variable visuelle de la carte ne représente la difficulté d'un secteur. Elle reste filtrable (fourchette) et lisible dans la fiche (histogramme). Le commentaire de `tokens.css` explique que l'ancien mode « voies par cotation » est devenu un filtre qui ne teinte plus rien. La question de l'utilité d'une cotation sur la carte reste ouverte, elle n'est pas tranchée par cet audit.
- **Sous-utilisation de l'ensoleillement.** Seule la fiche le montre (rose des vents). La carte ne le code pas. Même remarque, même statut.

### 2.5 Redondances et conflits

- **Redondance voulue** : la catégorie d'objet est portée par la forme et par la teinte. C'est le bon usage de la redondance : la teinte seule échouerait à WCAG 1.4.1.
- **Redondance voulue** : l'état « Prête » du bouton de préparation change de libellé et de teinte (`--forest` vers `--cotation`, ΔE 23, contraste 1,77:1 entre les deux). Le libellé porte l'information, la teinte l'appuie.
- **Conflit sur `--clay`** : une teinte de donnée (secteur, mode « tous ») sert aussi d'accent d'interface (survol des liens, état d'erreur, bandeau hors ligne). Elle ne sert jamais à deux propriétés de donnée.
- **Conflit sur `--teal`** : couleur des parkings, et survol du bouton primaire des fiches via `--teal-dark` (`adaptations.css`). Le bouton passe de `--forest` à `--teal-dark` au survol, puis à `--forest-dark` à l'appui. Le survol emprunte la teinte d'une catégorie de donnée.

## 3. Audit dataviz moderne

### 3.1 Principes

- **Hiérarchie.** Le nom du site (majuscules, graisse 600) domine le nom du secteur (minuscules, graisse 500, fond plus transparent). Les cercles les plus grands se voient en premier. Dans la fiche, la valeur est en encre pleine et le libellé en gris : la hiérarchie passe par la couleur, pas par la taille.
- **Densité.** Les libellés de secteur n'apparaissent qu'à fort zoom, avec anti-collision. Sous le seuil de simplification, tous les cercles deviennent un point uniforme de 3,5 px : la lisibilité prime sur la quantité d'information.
- **Data-ink (Tufte).** Peu de décoration. Le halo blanc est la seule encre sans fonction informationnelle propre, sa seule utilité réelle est de séparer des cercles superposés.
- **Accessibilité.** Cibles de 44 px sur pointeur grossier (filtres, boutons, marqueurs DOM). Les cercles de la couche native, plus petits, ont une tolérance de clic de 18 px autour du point (`MARGE_TACTILE_FALAISE`), ce qui donne une zone tactile effective d'environ 36 px de côté au minimum. Seule limite : sous les 44 px de la règle générale, compensée par la sélection du cercle le plus proche.

### 3.2 Récents

- **Couleurs et daltonisme.** Les trois teintes des modes ne sont jamais affichées ensemble sur la carte (un seul mode à la fois), donc la paire la plus fragile (clay contre gv, ΔE 13 en protanopie) ne se présente pas. Les paires effectivement côte à côte (couenne contre gv dans l'histogramme, parking contre gîte, secteur contre parking) restent à ΔE 27 ou plus sous les trois simulations, et sont de toute façon doublées par la forme.
- **Popups.** Pas d'infobulle au survol : l'interface est tactile d'abord. La fiche ouvre dans un panneau latéral (bureau) ou une feuille basse (mobile), jamais devant le point cliqué.
- **Légende.** Dynamique : la pastille « Secteurs » prend la couleur du mode actif, les cercles de référence suivent le mode, un message remplace les cercles quand ils seraient trompeurs (« Zoomez pour voir la taille proportionnelle », « Taille masquée, vue épurée »). Pas de légende qui répète les étiquettes de la carte. Les cercles de légende en simple contour muet n'encodent que la taille, la teinte restant portée par la pastille voisine : décision documentée et cohérente.
- **Animations.** Transitions de 0,2 s sur l'ouverture des panneaux, la pastille de légende et l'opacité des marqueurs. Tout est fonctionnel. `prefers-reduced-motion` est géré aussi bien en CSS qu'en JavaScript (durée de vol à 0).

### 3.3 Incohérence légende-carte hors vue rapprochée

`expressionCouleurCercles()` renvoie `couleurEloigne` (`--clay`) sous `ZOOM_SIMPLIFICATION`, quel que soit le mode. `construireLegendeFalaises()` pose toujours `--remplissage` à la couleur du mode. En mode « Couenne » et vue d'ensemble, la légende montre une pastille ocre et la carte des points clay. Le message de la légende explique que la taille disparaît, pas que la teinte change.

## 4. Audit couleurs

### 4.1 Inventaire de `tokens.css`

42 déclarations au total. 27 portent une couleur, ce qui correspond au total « 14 d'origine + 13 ajoutées » annoncé (l'historique n'a pas été relu pour vérifier la répartition).

| Famille | Jetons | Nombre |
|---|---|---|
| Neutres | `--stone`, `--stone-dark`, `--paper`, `--blanc`, `--rose-pointe`, `--ink`, `--muted` | 7 |
| Accent d'interface | `--forest`, `--forest-dark` | 2 |
| Donnée et sémantique | `--clay`, `--clay-dark`, `--teal`, `--teal-dark`, `--gv`, `--couenne`, `--cotation` | 7 |
| Voiles et teintes | `--fond-label-site`, `--fond-label-secteur`, `--teinte-survol`, `--teinte-zebre` | 4 |
| Ombres | `--ombre-*` | 7 |

Les 15 autres déclarations sont 2 familles de police, 8 tailles `--fs-*`, 2 rayons et 3 dimensions de mise en page.

Références `var(--x)` dans le dépôt : `--muted` 57, `--stone-dark` 51, `--forest` 44, `--paper` 35, `--ink` 27, `--clay` 12, `--stone` 4, `--clay-dark`, `--teal`, `--teal-dark`, `--gv`, `--couenne` 3 chacun, `--forest-dark` et `--cotation` 2, `--blanc` et `--rose-pointe` 1. Aucune couleur orpheline : chaque jeton est utilisé au moins une fois.

### 4.2 Couleurs en dur hors de `tokens.css`

La convergence de l'étape 9 tient. Il en reste quatre catégories, toutes justifiables :

- `'#ffffff'` dans `couche-falaises.js:64` (halo des cercles). MapLibre ne résout pas `var()`, mais le code lit déjà `--clay` par `getComputedStyle` dans `carte.js:292` : le même mécanisme couvrirait `--blanc`.
- `'#a8452f'` en repli dans `carte.js:292` et `symboles.js:79`, doublons de `--clay` qui n'ont d'effet qu'avant le chargement de la feuille de style.
- `#fbfaf6` et `#efece3` dans les balises `<meta name="theme-color">` et `manifest.webmanifest` (une meta ne lit pas de variable CSS).
- `outils/generer-icones.js` (`#a8452f`, `#fbfaf6`) et un `rgba` dans `charte-graphique.html`.

### 4.3 Cohérence de la palette

Palette terreuse, homogène avec le thème (roche, forêt, argile). Pas de couleur isolée : même `--cotation`, la moins utilisée, appartient à la famille verte de `--forest`. Trois verts proches coexistent (`--forest` pour l'interface, `--cotation` pour l'état « Prête », `--teal` pour les parkings, distances ΔE de 19 à 23). Aucun n'est affiché à côté d'un autre dans un même rôle, donc sans conséquence.

### 4.4 Contrastes de texte

Tous les usages de texte mesurés passent AA (4,5:1) avec marge : voir tableau A. Passent aussi AAA (7:1) : `--ink` (14,09), `--forest` (9,33), `--teal-dark` (9,05), `--clay-dark` (8,56) et le texte `--paper` sur `--forest`, `--forest-dark` et `--clay-dark`. Restent entre AA et AAA : `--muted` (6,19 sur `--paper`, 5,47 sur `--stone`), `--clay` (5,65), `--cotation` (5,26), `--paper` sur `--teal` (5,65).

Les libellés de carte, `--muted` sur un voile de `--paper`, restent à 5,26:1 ou plus sur les quatre fonds de carte (tableau B). Le voile de secteur à 65 % sur l'eau est le cas le plus serré.

### 4.5 Taille de police

Le plus petit texte du site est la rose des vents à 10 px (11 px pour la pointe active), sous le plancher de l'échelle (`--fs-2xs`, 11,2 px). Le « P » du parking est fixé à 12 px. Ces trois valeurs échappent aux jetons.

## 5. Cohérence carte et fiches

| Propriété | Carte | Fiche | Légende | Verdict |
|---|---|---|---|---|
| Parking | carré teal | tag `--teal-dark`, badge carré teal | carré teal | cohérent |
| Gîte | losange ink | tag `--ink` | losange ink | cohérent |
| Secteur | cercle `--clay` (mode « tous ») | tag `--clay` | pastille à la couleur du mode | cohérent en vue rapprochée, voir 3.3 sinon |
| Couenne, grande voie | ocre, brun (mode actif) | cases ocre, brun | pastille ocre, brun | cohérent, avec le défaut de contraste 2.3 sur la carte |
| Orientation | non codée | rose des vents | non codée | absence sans conflit |

Aucun cas où une même propriété change de variable entre la carte et la fiche. Un secteur reste clay dans la fiche même quand le mode de la carte le peint en ocre : l'étiquette code la catégorie, le cercle code le type, ce qui est cohérent.

## 6. Rapport

### 6.1 Points forts

- Une variable par propriété, et la redondance forme + teinte exactement là où l'accessibilité l'exige.
- Paire couenne / grande voie de l'histogramme : teinte et valeur différentes, séparées sous protanopie, deutéranopie, tritanopie et en niveaux de gris.
- Légende dynamique, honnête sur ce qui est visible, avec cercles de référence calculés par la même formule que les marqueurs.
- Contrastes de texte tous conformes AA, majoritairement AAA.
- Jetons réellement tenus : plus de couleur en dur hors cas techniques.
- Mouvement réduit respecté de bout en bout. Cibles tactiles traitées, y compris pour la couche native.

### 6.2 Points faibles

| # | Constat | Mesure | Gravité |
|---|---|---|---|
| W1 | Mode « Couenne » sous 3:1 sur le fond de carte, halo blanc sans effet | 2,88 terre, 1,90 eau, 2,62 parc ; halo 1,11 | moyenne |
| W2 | Pastille de légende différente de la carte hors vue rapprochée | pastille ocre, cercles clay | moyenne |
| W3 | Bordures des cases de filtre sous 3:1 | 1,36:1 | basse (l'état coché reste lisible par le fond plein) |
| W4 | Rayon affine à plancher de 7 px, commentaire inexact | surface ×11 pour valeur ×300 | basse (compensée par la légende) |
| W5 | Tailles de police 10, 11 et 12 px hors échelle | rose des vents, « P » | basse |
| W6 | Commentaire périmé de `--muted`, jeton `--cotation` mal nommé, `#ffffff` et `#a8452f` dupliqués | | très basse |
| W7 | Survol du bouton primaire en `--teal-dark`, teinte d'une catégorie de donnée | | très basse |
| W8 | Cotation et ensoleillement sans variable graphique sur la carte | | à arbitrer, choix documenté |

### 6.3 Recommandations, classées bénéfice sur effort

1. **Rendre le mode « Couenne » lisible sur la carte (W1).** Foncer `--couenne` ne règle rien : la fenêtre est vide. À `#b4842a` le cercle atteint 3,00:1 sur la terre et reste à 3,01:1 contre `--gv`, sans aucune marge, et 1,98:1 sur l'eau. Le levier est ailleurs : remplacer le halo blanc (1,11:1) par un contour fin sombre (`--ink` ou la variante de la teinte) sur les cercles. Le contour porte alors la frontière à plus de 3:1 sans toucher au jeton ni à la paire de l'histogramme. Effort faible (une propriété de couche, lue par `getComputedStyle` comme `--clay`), à vérifier au rendu sur les trois fonds.
2. **Aligner la pastille de légende sur la carte hors vue rapprochée (W2).** Une condition dans `rafraichirLegendeFalaises`, qui connaît déjà `modeSimplifieActuel` : poser `--clay` quand les cercles sont réduits. Effort très faible.
3. **Bordure des cases de filtre (W3).** Passer la bordure non cochée de `--stone-dark` à `--muted` (6,19:1), ou créer un jeton de filet de contrôle à 3:1. Effort très faible, vérifier le poids visuel sur la feuille mobile.
4. **Hygiène des jetons (W5, W6, W7).** Corriger le commentaire de `--muted`, renommer `--cotation` en `--pret` (un seul usage, le bouton « Prête »), lire `--blanc` pour le halo, ramener les 10 et 11 px de la rose sur `--fs-2xs`, faire passer le survol du bouton primaire à `--forest-dark` (jeton qui existe déjà). Effort très faible, aucun effet visuel notable.
5. **Option, à valider : fourchette de cotation sur la carte (W8).** Afficher « 5c-7a » dans l'étiquette de secteur à fort zoom, en texte, sans nouvelle variable de couleur. La donnée existe déjà (`nbDansFourchette`). Effort moyen. Cette piste ré-ouvre un choix pris, elle ne se justifie que si les grimpeurs la demandent sur le terrain.

### 6.4 Ce qu'il ne faut pas changer

- La paire couenne / grande voie dans l'histogramme (écart de valeur et de teinte, robuste au daltonisme et aux niveaux de gris).
- L'encodage de la catégorie d'objet par la forme, doublée de la teinte.
- La légende dynamique et ses messages, les cercles de légende en contour.
- Les cercles triés par valeur décroissante, l'opacité de 25 % pour les filtres.
- Le choix de la redondance textuelle (aria-label de l'histogramme) plutôt qu'une deuxième variable graphique.
- La pile de tailles `--fs-*`, la bascule mobile à 640 px, les cibles de 44 px.
- Le comportement `prefers-reduced-motion`.

## 7. Mesures

Méthode : luminance relative et rapport de contraste WCAG 2.x. Voiles composés sur chaque fond de carte avec l'opacité du jeton. Fond de carte lu dans le style `positron` : terre `rgb(242,243,240)`, eau `rgb(194,200,202)`, parc `rgb(230,233,229)`, bois `rgb(220,224,220)`. Daltonisme : matrices de Machado, Oliveira et Fernandes (2009) à sévérité 1,0, appliquées en RVB linéaire, puis distance en CIE Lab (ΔE76). Une distance sous 10 annonce une confusion probable.

Limites : les contrastes sont calculés sur des aplats, pas sur des captures de rendu réel (anti-aliasing, tuiles vectorielles, ombres). Aucune mesure de pixel au navigateur. ΔE76 est une mesure simple, moins fidèle que CIEDE2000 pour les teintes proches.

### A. Texte (seuil AA 4,5:1)

| Usage | Paire | Ratio | OK |
|---|---|---|---|
| Corps, valeurs de fiche | `--ink` sur `--paper` | 14,09 | oui |
| Liens, titres h3 | `--forest` sur `--paper` | 9,33 | oui |
| Libellés, notes | `--muted` sur `--paper` | 6,19 | oui |
| Libellés sur fond pierre | `--muted` sur `--stone` | 5,47 | oui |
| Tag falaise | `--clay` sur `--paper` | 5,65 | oui |
| Bouton contour | `--clay-dark` sur `--paper` | 8,56 | oui |
| Tag parking, badge site | `--teal-dark` sur `--paper` | 9,05 | oui |
| « P » du parking, 12 px gras | `--paper` sur `--teal` | 5,65 | oui |
| Bouton plein | `--paper` sur `--forest` | 9,33 | oui |
| Bouton plein pressé | `--paper` sur `--forest-dark` | 12,05 | oui |
| Bandeau hors ligne | `--paper` sur `--clay-dark` | 8,56 | oui |
| Bouton « Prête » | `--cotation` sur `--paper` | 5,26 | oui |
| Survol des liens | `--clay` sur `--stone` | 5,00 | oui |

### B. Libellés de carte (`--muted` sur voile de `--paper`)

| Libellé | terre | eau | parc | bois |
|---|---|---|---|---|
| site (85 %) | 6,14 | 5,76 | 6,03 | 5,97 |
| secteur (65 %) | 6,07 | 5,26 | 5,86 | 5,70 |

### C. Éléments graphiques (seuil 3:1, WCAG 1.4.11)

| Élément | Ratio | OK |
|---|---|---|
| Cercle `--clay` sur terre / eau / parc | 5,30 / 3,49 / 4,82 | oui |
| Cercle `--couenne` sur terre / eau / parc | 2,88 / 1,90 / 2,62 | **non** |
| Cercle `--gv` sur terre | 9,05 | oui |
| Case histogramme couenne sur `--paper` | 3,08 | oui |
| Case histogramme grande voie sur `--paper` | 9,66 | oui |
| Couenne contre grande voie | 3,14 | oui |
| Parking `--teal` sur terre | 5,30 | oui |
| Gîte `--ink` sur terre | 13,21 | oui |
| Filet de case de filtre `--stone-dark` sur `--paper` | 1,36 | **non** |
| Halo blanc sur terre | 1,11 | **non** (décoratif) |
| Pointe inactive de la rose (55 %) sur `--paper` | 1,20 | décoratif |

### D. Distinguabilité des teintes de données (ΔE76)

| Paire | normal | protanopie | deutéranopie | tritanopie |
|---|---|---|---|---|
| clay / couenne | 40 | 35 | 23 | 31 |
| clay / gv | 33 | **13** | 22 | 39 |
| clay / teal | 71 | 28 | 43 | 88 |
| clay / ink | 59 | 30 | 44 | 69 |
| couenne / gv | 45 | 47 | 44 | 33 |
| couenne / teal | 68 | 57 | 63 | 64 |
| couenne / ink | 68 | 65 | 67 | 57 |
| gv / teal | 44 | 28 | 31 | 54 |
| gv / ink | 27 | 18 | 23 | 30 |
| teal / ink | 32 | 28 | 27 | 36 |

Seule la paire clay / gv sous protanopie tombe près du seuil. Elle ne se présente jamais côte à côte (un mode à la fois).

### E. Luminosité

`--couenne` L\* 60 (luma 139), `--clay` L\* 42 (luma 88), `--teal` L\* 42, `--gv` L\* 28 (luma 63), `--ink` L\* 16. Clay et teal ont la même clarté : leur séparation repose sur la teinte et la forme.

### F. Fenêtre de réglage de `--couenne`

| Valeur | terre | `--paper` | `--gv` | eau |
|---|---|---|---|---|
| `#b8872b` (actuel) | 2,88 | 3,08 | 3,14 | 1,90 |
| `#b4842a` | 3,00 | 3,20 | 3,01 | 1,98 |
| `#b08129` | 3,13 | 3,34 | 2,89 | 2,06 |

Vouloir 3:1 contre la terre et contre `--gv` en même temps ne laisse aucune marge : c'est la raison de recommander un contour plutôt qu'un jeton plus foncé.

## 8. Suites données

Corrections du 2 décembre 2026, un commit par recommandation, tests statiques et de parcours verts à chaque étape (statique de 145 à 151 tests, parcours de 101 à 107). Les sections 1 à 7 ci-dessus n'ont pas été réécrites : elles restent l'état d'avant.

### 8.1 Recommandations retenues

| Reco | Constat visé | Correction | Commit |
|---|---|---|---|
| 1 | W1 : mode « Couenne » sous 3:1 sur le fond de carte | Le halo blanc des cercles est remplacé par un contour `--ink` de 1,5 px de près et 1 px en vue d'ensemble. Le contour suit l'opacité du remplissage, car `circle-opacity` ne touche pas le trait : un secteur écarté par un filtre aurait gardé un anneau plein autour d'un disque à 25 %. | `6be0a28` |
| 2 | W2 : pastille de légende différente de la carte | `infosLegendePourMode` reçoit un indicateur de vue réduite. `rafraichirLegendeFalaises` le tire de la raison pour laquelle la taille est masquée (zoom d'ensemble ou vue épurée), les deux cas où la couche impose `--clay`. | `b7ec362` |
| 3 | W3 : bordure des cases de filtre à 1,36:1 | Bordure de `.case-ensoleillement` en `--muted`, la même que `.legende-toggle`. | `fee285d` |
| 4 | W5, W6, W7 : hygiène des jetons | Commentaire périmé de `--muted` réécrit. `--cotation` renommé `--pret` (même valeur). `--blanc` documenté. Libellés de la rose des vents sur `--fs-2xs` et `--fs-xs`. Survol du bouton primaire en `--forest-dark` au lieu de `--teal-dark`. | `80f37a9` |

Tests ajoutés : contour lu dans les pixels peints sur Chromium, Firefox et WebKit, pastille de légende dans les trois modes de près, de loin et en vue épurée, lisibilité des cases cochées et non cochées, rose des vents et survol du bouton sur une vraie fiche, et un contrôle statique qui refuse toute variable CSS utilisée sans être déclarée (il attrape un renommage incomplet). Le test des couleurs de mode portait sur `--cotation`, qui n'en est plus une : il porte désormais sur les trois couleurs réellement peintes, `--clay`, `--couenne` et `--gv`.

### 8.2 Mesures avant et après

Contour des cercles contre les fonds de `positron` :

| Contour | terre | eau | parc | bois |
|---|---|---|---|---|
| Avant : halo blanc `#ffffff` | 1,11:1 | 1,69:1 | 1,22:1 | 1,34:1 |
| Après : `--ink` `#232a23` | 13,21:1 | 8,70:1 | 12,02:1 | 10,95:1 |

Le remplissage ocre du mode « Couenne » ne change pas (2,88:1 sur la terre) : le contour porte la frontière du cercle, le jeton `--couenne` reste intact, ainsi que sa paire avec `--gv` dans l'histogramme.

Bordure d'une case de filtre non cochée sur `--paper` :

| Bordure | Contraste |
|---|---|
| Avant : `--stone-dark` `#ddd8c9` | 1,36:1 |
| Après : `--muted` `#5a6058` | 6,19:1 |

### 8.3 Écarts et dette

- **`--blanc`.** Il ne servait pas au halo des cercles, qui était un littéral `'#ffffff'` dans `couche-falaises.js` : les sections 4.2 et 6.3 le présentaient à tort comme l'usage à reprendre. Son usage réel est la bordure blanche des marqueurs parking et gîte (`.marqueur-visuel`), maintenant documenté dans `tokens.css`. Ces marqueurs gardent donc une bordure blanche alors que les cercles ont un contour sombre. Cet écart de langage visuel reste à trancher.
- **Rose des vents.** Le SVG a un `viewBox` de 64 affiché à 56 px, donc le texte est rendu à 87,5 % de sa valeur CSS. Les « 10 et 11 px » relevés dans la synthèse, en 4.5 et en 6.3 étaient des valeurs CSS, le rendu réel était de 8,75 et 9,6 px. Après alignement sur l'échelle : 9,8 px (`--fs-2xs`) et 10,5 px (`--fs-xs`), toujours sous les 11,2 px nominaux du palier. Dette : afficher la rose à 64 px (rendu 1:1) décalerait l'en-tête de fiche, dont `.popup-coin` est fixé à 56 px.
- **Cases de filtre.** Seule `.case-ensoleillement` est corrigée. Les boutons « Épurer » et « Réinitialiser », le tri des voies et d'autres commandes gardent une bordure `--stone-dark` à 1,36:1.
- **Marqueur « P ».** Il reste à 12 px : il vit dans un carré fixe de 22 px, et une police en `rem` le ferait déborder si l'utilisateur agrandit le texte du navigateur.
- **Survol et appui du bouton primaire.** Le survol passe à `--forest-dark`, qui est aussi la couleur de l'état pressé : seul le décalage de 1 px distingue encore les deux.

### 8.4 Limites de l'audit

- Les contrastes sont calculés sur des aplats, à partir des valeurs des jetons et des couleurs du style `positron`. Aucun n'a été mesuré dans le navigateur (anti-aliasing, tuiles vectorielles, ombres). Le test de parcours du contour lit les pixels peints et exige un bord sombre (luminance 90 au plus sur 255), sans calculer de rapport de contraste WCAG.
- Le fond de carte a été relevé sur quatre couches (terre, eau, parc, bois), pas sur les routes, le bâti ni les différents niveaux de zoom.
- Les distances de teinte sont des ΔE76, pas des CIEDE2000. Elles n'ont pas été recalculées après les corrections, les teintes de données n'ayant pas changé.
- L'audit lit le code et des captures. Il ne comporte ni test avec des grimpeurs ni mesure de lisibilité en plein soleil.

### 8.5 Recommandation écartée

La recommandation 5, la fourchette de cotation dans l'étiquette de secteur, est écartée : elle rouvre un choix déjà pris. Le mode de carte « voies par cotation » a été retiré au profit d'un filtre qui ne teinte plus rien, et l'étiquette y ramènerait la cotation par un autre chemin. À rouvrir seulement si des grimpeurs la demandent sur le terrain.
