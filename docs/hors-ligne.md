# Hors-ligne et fond de carte

## Hors-ligne (déjà actif)

`sw.js` applique une stratégie par type de ressource :

- **Coquille + données** (pages, CSS, JS, `maplibre-gl`, `data.geojson`,
  `routes/<slug-site>.json`) : **pré-cachées à l'install** puis servies en
  **stale-while-revalidate** → l'app (HTML, JS, styles, données, lib de
  carte, détail des voies) démarre **offline dès la première ouverture**, en
  servant le cache instantanément (aucun aller-retour réseau, important en
  contexte faible réseau) tout en se rafraîchissant en arrière-plan pour la
  visite suivante.
- **`maplibre-gl` est servi par le site** (`assets/vendor/maplibre/`), pas par
  un CDN. Une version antérieure de ce document notait que le build ESM 6.4.1
  ne chargeait pas ses tuiles vectorielles servi depuis le même domaine que la
  page. Ce blocage ne se reproduit plus dans les conditions testées : les
  versions 6.4.1 et 6.20.0, sous Chromium (service worker actif ou bloqué),
  Firefox et WebKit de Playwright sous Windows (service worker bloqué). Tuiles,
  style et worker se chargent en 200. Ses fichiers sont **ajoutés au pré-cache**
  du service worker : ils sont disponibles hors-ligne dès l'install.
  Sur le moteur WebKit de Playwright, la carte n'atteignait pas l'état « prête »
  avec le CDN et l'atteint avec la copie locale. Le risque est supprimé sur ce
  moteur seulement ; Safari réel reste à confirmer.
- **Tuiles / fond de carte** (OpenFreeMap, cross-origin) : **cache d'abord**,
  dans un cache **séparé** (`sorties-escalade-tuiles-v1`) — les tuiles sont
  versionnées (immuables, le numéro de modèle est dans l'URL) : une fois
  affichées, elles sont servies du cache **instantanément et sans bande
  passante** aux visites suivantes (l'objectif premier du site). Le style du
  fond seul suit stale-while-revalidate (petit fichier, il porte le modèle
  du jour).

### Première visite et installation

Le worker est **enregistré après l'événement `load`** (`sw-client.js`), pour que
l'installation (une cinquantaine de fichiers, plus les `routes/`) ne démarre pas
en même temps que la page. `load` n'attend ni le style ni les tuiles du fond de
carte, qui viennent de `fetch` : le gain porte sur le démarrage des scripts, pas
sur le fond de carte. Pendant l'installation la page n'est pas contrôlée par le
worker et fonctionne normalement par le réseau. Il n'y a **pas de
rechargement automatique** à la prise de contrôle : la page marche déjà, un
rechargement ferait clignoter la carte.

L'**installation est tolérante** aux fichiers absents du déploiement : une
réponse HTTP d'erreur (404) pour une entrée du `PRECACHE` est signalée en
console (`sw.js : N fichier(s) du pré-cache absent(s)`), les autres fichiers sont
mis en cache et le worker s'installe. Un **échec réseau** reste bloquant :
une coquille partielle remplacerait à l'activation l'ancienne coquille
complète, alors qu'en échouant, l'installation est retentée plus tard et
l'ancien worker continue de servir. Un fichier signalé absent n'est pas
disponible hors ligne tant qu'il n'a pas été vu une fois en ligne.

Le blocage à la première visite n'a pas été reproduit sur Chromium, Firefox et
WebKit (réseau normal, Slow 4G, 3G). Les corrections apportées (enregistrement
après `load`, installation tolérante) sont des améliorations de robustesse, pas
une correction d'un bug identifié. Si le blocage se reproduit, fournir :
navigateur, appareil, réseau, navigation privée ou non, et ce qui reste
exactement à l'écran. Le parcours `tests/parcours/service-worker.test.js` charge
la carte sans rechargement sur les trois moteurs.

### « Préparer le hors-ligne »

Le cache des tuiles ci-dessus est **réactif** : il ne protège que les zones
déjà affichées. Arriver sur une falaise jamais consultée, sans réseau,
donnait donc un fond gris. Le bouton **« Préparer »** (dans l'en-tête, voir
`assets/js/hors-ligne.js`) inverse la logique : il télécharge à l'avance le
fond autour de tous les points de la sortie.

Ses libellés tiennent dans un budget de 107 px mesuré à 390 px de large, et
aucun état de repos ne dépasse 98 px : `Préparer` (83) → `Prête` (60). L'état
terminé **rétrécit** le bouton, jamais l'inverse — un libellé qui s'élargit
coupait le titre de la sortie et déformait le lien de retour.

- **Disques autour des points, pas le rectangle englobant** : le bbox complet
  de la sortie Drôme représente ~13 000 tuiles / ~650 Mo. Les falaises sont
  des points dispersés : un anneau de ±1 tuile autour de chacun, dédupliqué,
  tombe à **487 tuiles / ≈ 21,3 Mo** (z7 à z14, voir plus bas le coût réel par
  lieu).
- **z7 à z14** : la source OpenFreeMap déclare `maxzoom: 14`. Au-delà, aucune
  tuile n'existe (MapLibre sur-zoome celle de z14) — pré-charger z15/z16 ne
  téléchargerait que des 404. Le plancher est z7 : la vue d'ensemble de la
  Drôme sur mobile s'ouvre au zoom 7,9, donc en tuiles z7 (voir « Zone
  couverte »). z6 n'est pas inclus, voir « Dette » plus bas.
- Les **glyphes** (plages latines) sont inclus : sans eux, un fond hors-ligne
  s'afficherait sans aucun nom de lieu.
- L'URL des tuiles contient l'horodatage du build planète OpenFreeMap
  (`/planet/20260823_080002_pt/...` à l'origine, `/backup_planet/20261122_124456_pt/...`
  relevé en novembre 2026). À chaque nouveau build, ce chemin change
  et **toutes les tuiles en cache deviennent inatteignables d'un coup** : la
  préparation mémorise ce modèle et bascule le bouton sur « Repréparer » si le
  fond a changé depuis.

**Ce qui est enregistré, et à quelle condition.** `nbTuiles` est le nombre de
tuiles **réellement obtenues**, pas le nombre visé : c'est la seule valeur sur
laquelle on puisse fonder une promesse. En dessous de `SEUIL_REUSSITE` (50 %),
rien n'est écrit du tout — le bouton affiche « Échec » en nommant la cause, et
un état correct plus ancien survit à la tentative ratée.

Ce plancher répare un défaut franc : le lot était auparavant enregistré comme
une réussite quel que soit le résultat. Hors ligne, un clic écrivait
« prête, 463 tuiles » en **une seconde** alors que 465 fichiers sur 469 avaient
échoué — seul un `console.warn` en gardait trace. Une confiance fausse est pire
que pas de fonctionnalité : elle ne se découvre qu'au pied de la falaise, sans
réseau pour rattraper. Le partiel reste toléré au-dessus du seuil (mieux vaut
95 % de la zone que rien), mais il est alors **dit** dans la description du
bouton.

**« Prête » est vérifié dans Cache Storage.** L'état écrit dans `localStorage`
ne prouve pas que les tuiles sont rangées : le navigateur peut vider le cache
sans toucher à `localStorage`, et un téléchargement lancé sans le service worker
n'alimente aucun cache. Au montage, après chaque préparation et à la prise de
contrôle du worker, `hors-ligne.js` cherche dans `sorties-escalade-tuiles-v1`
les tuiles **de ce lieu** (celles que `tuilesPourPoints` calcule pour les points
de la page) sur le modèle de fond enregistré. En dessous de `SEUIL_REUSSITE`
(50 %) de ces tuiles, le bouton affiche « Préparer », même si l'état dit le
contraire. L'état est unique pour tout le site : sans cette limite au lieu,
préparer la Drôme ferait afficher « Prête » sur la page de Crozon. Les tuiles
d'un autre build ou d'un autre lieu ne comptent pas. Si la vérification est
impossible (API absente, erreur, modèle sans gabarit exploitable), l'état écrit
fait foi. Les URLs se reconstruisent à partir du gabarit entier enregistré
(`/backup_planet/<build>/{z}/{x}/{y}.pbf`, forme actuelle).

### Zone couverte par « Préparer », et `bounds`

**Aucun `bounds` n'est défini** : ni dans le code du site, ni sur la source
`openmaptiles` du style `positron`, qui pointe vers la TileJSON
`https://tiles.openfreemap.org/backup_planet` dont les `bounds` couvrent le
monde entier (relevé en décembre 2026). Ce qui borne le téléchargement est la
liste de tuiles de `tuilesPourPoints` : un anneau d'une tuile autour de chaque
point du lieu (falaises, parkings, gîte), aux zooms 7 à 14. Un `bounds` sur la
source ne changerait pas cette liste, il ne limite que les tuiles demandées par
la carte en s'affichant. Il couperait en plus le fond de carte au bord de
l'emprise des points, alors que la vue initiale la dépasse. Pour ces deux
raisons aucun `bounds` n'a été ajouté.

Ce que la liste contient, par lieu, avec le coût réel (tailles de tuiles
échantillonnées sur OpenFreeMap, build 20261122, en Mo décodés, soit la place
occupée dans le cache ; le transfert compressé en fait environ 65 %) :

| Lieu | Points | Tuiles | Taille réelle | Avant z7-8 (z9-14) | dont hors de l'emprise des points |
|---|---|---|---|---|---|
| vallee-drome-diois | 145 | 487 | ≈ 21,3 Mo | 463 tuiles, ≈ 14,6 Mo | 111 (23 %) |
| presquile-crozon | 64 | 117 | ≈ 4,8 Mo | 99 tuiles, ≈ 3,3 Mo | 83 (71 %) |
| dentelles-montmirail | 55 | 84 | ≈ 10,1 Mo | 66 tuiles, ≈ 5,0 Mo | 71 (85 %) |
| cassis-ciotat | 117 | 151 | ≈ 10,2 Mo | 133 tuiles, ≈ 5,9 Mo | 83 (55 %) |

Les tailles viennent des tuiles réelles : la Drôme a été mesurée de z6 à z10
en entier, et sur 12 tuiles par zoom de z11 à z14 ; pour les autres lieux
seuls quelques zooms ont été échantillonnés, z11 et z13 sont interpolés. Elles
varient d'un lieu à l'autre (Crozon, très maritime, pèse 110 Ko par tuile z7
contre 286 Ko pour la Drôme). L'ancien chiffre de « ~21 Mo » pour la Drôme
venait d'une estimation à 45 Ko par tuile appliquée à 463 tuiles ; la
préparation z9-14 pesait en réalité ≈ 14,6 Mo, c'est le passage à z7 qui amène
la Drôme à ≈ 21,3 Mo.

**Le coût dépend du zoom, pas du nombre de tuiles.** Une tuile z6 à z9 pèse de
240 à 290 Ko (Drôme), une tuile z10 environ 130 Ko, z12 environ 27 Ko, z14
environ 14 Ko. Ajouter z7 et z8 n'ajoute que 24 tuiles à la Drôme (+5 %), mais
+6,6 Mo (+45 %). Le contrôle d'espace de « Préparer » (`octetsEstimes`,
`hors-ligne.js`) estime donc par palier : 250 Ko par tuile de z9 et moins,
100 Ko de z10 à z12, 20 Ko de z13 et z14, plus 45 Ko par glyphe. Ces paliers
arrondissent au-dessus : la Drôme est estimée à ≈ 28,0 Mo pour ≈ 21,3 Mo
réels, Crozon à ≈ 11,9 Mo pour ≈ 4,8 Mo, les Dentelles à 10,0 Mo pour 10,1 Mo. Le contrôle sert à refuser un quota
manifestement trop juste, une marge ne coûte rien. L'ancien tarif unique de
45 Ko sous-estimait les Dentelles de 2,7 fois. Un test statique vérifie que
l'estimation reste entre 0,9 et 3 fois la taille réelle de chaque lieu.

« Hors de l'emprise » désigne les tuiles qui ne touchent pas le rectangle
englobant des points. Il y en a par construction : au zoom 9 une tuile mesure
une cinquantaine de kilomètres et au zoom 7 plus de deux cents, l'anneau
déborde donc de plusieurs centaines de kilomètres autour du lieu au zoom le plus
bas ; aux zooms élevés il reste à 1 ou 2 km. Ces tuiles donnent le contexte
autour des points, sans elles la carte hors ligne serait blanche dès qu'on
s'écarte d'un point.

Couverture mesurée côté carte (Chromium, vue initiale, quatre coins de la zone
atteignable `setMaxBounds` au même zoom, puis dézoom maximal, sur huit cas
lieu × écran, 115 tuiles) : avec z9-14 la liste en contenait 73 %, avec z7-14 elle
en contient 87 %. La **vue initiale est maintenant couverte partout** (38 tuiles
sur 38). Elle ne l'était pas sur mobile pour la Drôme : à 390 px de large la
carte s'ouvre au zoom 7,9 et demande des tuiles z7, que l'ancienne liste ne
contenait pas, alors que « Préparer » cliqué dès la première visite laisse la
vue initiale hors du cache (le worker ne contrôlait pas encore la page). Le
dézoom maximal passe de 22 à 32 tuiles sur 36. Un test, « Zone du
pré-téléchargement », lance une préparation avec des tuiles simulées et vérifie
que les URLs demandées sont exactement celles de `tuilesPourPoints` (z7 à z14,
toutes à une tuile d'un point du lieu, sur les quatre lieux) ; un second vérifie
que les tuiles z7-8 de la vue initiale de la Drôme sur mobile y figurent.

**Dette connue.**

- **Dézoom maximal de la Drôme sur mobile** : la carte descend jusqu'au zoom
  6,9, donc en tuiles z6, absentes de la liste (0 tuile sur 4). Les ajouter coûte
  ≈ 3 Mo de plus pour la Drôme (≈ 24,5 Mo en tout), pour un cas rare : z6 est
  écarté.
- **Variante moins coûteuse, non réalisée** : au lieu de z7-8 pour tous les
  points, ne précharger que les tuiles de la **vue initiale** et du **dézoom
  maximal** de la vraie carte (de l'ordre de 8 à 12 tuiles par lieu). Elle
  coûterait environ 2 à 3 Mo pour la Drôme au lieu de 6,6, et couvrirait le z6 de
  la Drôme sur mobile. Elle demande de lire le zoom et les limites de la carte au
  moment de préparer, donc plus de code et un résultat qui dépend de l'écran.
- **Anneau 2** : écarté. Il fermerait les coins de la zone atteignable surtout
  sur bureau, pour +5 à +15 Mo par lieu (z9-14) ou +9 à +31 Mo (z7-14).
- **Préparations déjà faites en z9-14** : elles restent affichées « Prête »
  (la vérification exige 50 % des tuiles de la liste actuelle, et elles en
  contiennent de 79 % aux Dentelles à 95 % pour la Drôme) sans les tuiles z7-8.
  Un nouveau clic sur le bouton les ajoute.
- **Tailles par lieu non mesurées en entier** : seule la Drôme l'a été de z6 à
  z10 ; les autres lieux reposent sur des échantillons et des interpolations.
- **Temps de préparation non mesuré** : le passage à z7 ajoute 24 tuiles à la
  Drôme (487 au lieu de 463) mais environ 45 % d'octets (≈ 21,3 Mo au lieu de
  ≈ 14,6 Mo). À débit égal la préparation dure donc plus longtemps ; la durée
  d'une préparation réelle n'a pas été chronométrée, et le téléchargement reste
  limité à 4 requêtes simultanées (conditions d'OpenFreeMap).

Le bouton reste **cliquable une fois la carte préparée** : un nouveau clic
remet la préparation à jour, et pendant le téléchargement il sert à annuler.

Le bouton se **désactive** dans deux cas, la raison étant portée par
`title`/`aria-label` : **hors ligne**, et **tant que le service worker ne
contrôle pas la page** (premières secondes d'une première visite, rechargement
forcé par Ctrl+F5, navigateur sans service worker). Dans le second cas le
téléchargement n'alimenterait aucun cache et l'état « Prête » serait faux. Le
bouton se dégrise tout seul à la prise de contrôle (`controllerchange`). Un
clic forcé est ignoré par `preparer()`. Pendant une préparation en cours le bouton sert à
annuler et reste actionnable. Désactiver ne suffit pourtant pas : le
réseau peut tomber *pendant* le téléchargement, cas le plus réaliste sur la
route. C'est le plancher ci-dessus qui est le vrai garde-fou.

**L'indicateur hors-ligne** (`.bandeau-hors-ligne`) est une puce **permanente**
posée sur la carte, en haut à gauche. Permanente parce qu'être hors ligne est
un *état* et non un évènement : un message qui s'efface laisserait sans réponse
celui qui regarde l'écran cinq minutes plus tard. Sur la carte plutôt qu'en bas
parce que **recouvrir le canevas est gratuit — rien d'actionnable n'y est
caché — tandis que recouvrir de l'interface coûte** : ancrée en bas, la barre
masquait entièrement l'attribution OpenStreetMap (obligation de crédit),
mangeait 7 px de la légende dépliée et 27 px de la fiche mobile. Elle ne
réserve aucune place ; sur desktop elle revient dans le flux du panneau, dont
la hauteur varie au repli.

### Durabilité du stockage, et installation

Télécharger 21 Mo ne sert à rien si le navigateur les jette avant la sortie.
Par défaut le stockage d'un site est **best-effort** : évinçable dès que la
place manque. WebKit va plus loin et supprime le stockage scriptable d'un site
après **7 jours sans visite** en tant que site principal — soit exactement le
scénario visé (préparer chez soi, arriver à la falaise deux semaines plus
tard, sans réseau pour rattraper). Deux parades, cumulables :

- **`navigator.storage.persist()`**, réclamé **au clic sur « Préparer »** et
  jamais au chargement : les navigateurs accordent sur des heuristiques
  d'engagement, et une action explicite de l'utilisateur est le meilleur
  moment pour la demander. `persisted()`, qui ne déclenche aucune permission,
  est relu au montage pour que l'infobulle dise la vérité à chaque visite. Si
  la durabilité n'est pas acquise, « Prête » l'annonce et donne la parade :
  rouvrir le site avant de partir remet à zéro le compteur d'inactivité.
- **Installer le site** (`manifest.webmanifest`) : un site installé échappe à
  la purge WebKit des 7 jours, et Chrome accorde alors `persist()` sans
  discuter. C'est la seule parade fiable sur iPhone.

Le manifeste vit à la racine, avec `icones/`. Toutes ses URL sont
**relatives** (`start_url: "./"`, `scope: "./"`) : le site est servi depuis un
sous-chemin (`bellice.github.io/carto-escalade/`), un `/` initial pointerait
sur la racine du domaine. Les icônes sont les seuls bitmaps du site et ne sont
jamais sur le chemin de rendu — le navigateur ne les récupère qu'à
l'installation. Régénérables : `node outils/generer-icones.js`.

Une mise à jour (code ou données : nouveau `data.geojson`, `routes/`) finit
toujours par arriver toute seule grâce au stale-while-revalidate : le 1er
rechargement sert encore l'ancien contenu (HTML neuf, car les pages sont
servies réseau d'abord, mais CSS, JS et données du cache) tout en
déclenchant le rafraîchissement en arrière-plan, le 2e sert la version fraîche.
Pendant ce 1er rechargement la page mélange donc HTML récent et scripts
anciens. La **bannière « Nouvelle version disponible » + « Recharger »**
(`sw-client.js`, style dans `assets/style.css`) remplace l'attente passive du 2e
rechargement. Elle s'appuie sur deux signaux :

- **Un fichier du site a changé, `sw.js` identique** (le déploiement ordinaire,
  qui ne bumpe pas `CACHE_NAME`) : en revalidant, `sw.js` compare l'`ETag` (à
  défaut `Last-Modified`) de la réponse à celui du cache, et prévient les pages
  par un message `contenu-modifie`. Sans `ETag` ni `Last-Modified` des deux
  côtés, aucune alerte. Seules les ressources du site comptent : le style du
  fond de carte d'OpenFreeMap change sans que ce soit une nouvelle version.
  GitHub Pages envoie un `ETag`.
- **`sw.js` a changé** (`CACHE_NAME` bumpé, code du worker modifié) :
  `updatefound` sur l'enregistrement, puis `controllerchange` quand le nouveau
  worker (`skipWaiting` + `clients.claim`) prend la main. La toute première
  prise de contrôle n'est pas une mise à jour et ne déclenche rien.

Le bandeau ne s'affiche que lorsqu'une nouvelle version est détectée, une seule
fois par page, et reste jusqu'au clic (un toast qui s'efface se rate). « Recharger »
appelle `window.location.reload()` : le cache a déjà reçu la version fraîche,
la page repart à jour. Il se pose en haut, en couvrant l'en-tête (lien de
retour et « Préparer ») jusqu'au clic, parce que le bas et les coins de la carte
sont déjà pris par l'attribution, la légende et les contrôles. Si plusieurs
fichiers changent, la page peut recevoir plusieurs messages ; il n'y a qu'un
bandeau.

**Bumper
`CACHE_NAME`** dans `sw.js` reste utile pour forcer un renouvellement
**immédiat** (ex. correctif urgent), et reste **obligatoire quand on ajoute
un module JS** à la coquille : un nouvel import absent du pré-cache fait
échouer tout le graphe de modules au premier chargement hors ligne (constaté
en test). Ce bump n'efface **pas** les tuiles, qui vivent dans leur propre
cache — un déploiement de routine ne coûte donc jamais la préparation
hors-ligne de quelqu'un.

> **Dev avec Vite** : le service worker est volontairement désactivé (et
> désenregistré) quand la page est servie par Vite — son cache-first
> renverrait des ressources déjà transformées par Vite (html-proxy, modules
> réécrits) et casserait le chargement. Pour tester le comportement offline,
> servez le dossier avec un serveur statique simple (`python -m http.server`)
> ou directement le site déployé.

## Fond de carte : bande passante, pas PMTiles

Le fond de plan vient d'[OpenFreeMap](https://openfreemap.org) (vecteur,
libre, gratuit, sans clé), schéma OpenMapTiles — le style `positron` est
localisé dans le pré-cache du service worker.

Le premier chargement d'une zone nécessite du réseau (les tuiles de la zone
sont téléchargées puis mises en cache par le service worker) ; ensuite elles
sont servies **du cache, sans aucun octet réseau** — le principal levier de
bande passante du site (objectif : contexte réseau faible en falaise).

**Pourquoi pas un fond 100% local en PMTiles ?** Évalué (phase 4) et écarté
pour l'instant :
- OpenFreeMap ne publie **pas** de PMTiles (le planète complet en MBTiles
  fait ~90 Go) ; les extraits OpenMapTiles passent par MapTiler (payant).
- OSM (schéma `shortbread`) et IGN (tuiles avec clé, schéma propre) ne sont
  pas compatibles avec le style `positron` existant → le rendu changerait.
- Protomaps fournit des PMTiles régionaux, mais avec son propre schéma →
  même contrainte de refonte du style.

Si le vrai offline total devenait un jour nécessaire, la piste serait un
PMTiles régional Protomaps + un style adapté à son schéma — un changement de
rendu assumé, à trancher le moment venu.

## Limite connue : User-Agent

Les [conditions d'OpenFreeMap](https://openfreemap.org/tos/) limitent un
téléchargement hors-ligne à 3 000 tuiles, 50 Mo et 4 requêtes parallèles, et
demandent un `User-Agent` unique qui identifie l'application. La préparation
respecte les limites de volume et de parallélisme (`PARALLELE = 4` dans
`assets/js/hors-ligne.js`). Elle ne peut pas respecter la règle du
`User-Agent` : un navigateur interdit à une page web de fixer cet en-tête.

Un message a été envoyé à info@openfreemap.org le 2026-11-30 pour savoir si la
règle s'applique aux sites web. Sans réponse, rien ne change côté code.
