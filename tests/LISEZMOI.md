# Tests de non-régression

Deux niveaux, du plus rapide au plus lent. Lancer le premier coûte 0,1 s : il
n'y a aucune raison de s'en priver avant un commit.

```sh
npm run test:statique   # ~0,1 s, aucun navigateur, aucune dépendance
npm run test:parcours   # ~3 min 40, Chromium, connexion requise, 2 processus
npm test                # les deux
```

## Pourquoi cette suite existe

Chaque test correspond à une régression **réellement survenue** sur ce projet,
pas à une couverture théorique. Les trois plus coûteuses :

| Régression | Ce qui s'est passé | Test qui la rattrape |
|---|---|---|
| Curseur « trajet depuis le gîte » disparu | `build_db.py` recrée la base et vide `parking_hebergement_trajet`, alimenté uniquement par l'API IGN. `trajet_gite_min` repasse à `null`, le curseur se masque tout seul. | `statique` : parkings sans trajet · `parcours` : curseur proposé |
| Carte entièrement vide hors ligne | Un module ajouté sans être inscrit au `PRECACHE` du service worker : son import échoue au premier chargement hors ligne et fait tomber tout le graphe. | `statique` : modules dans PRECACHE · `parcours` : rechargement hors ligne |
| Détail des voies mort jusqu'au rechargement | Une promesse rejetée restait en cache : un seul raté réseau condamnait tout un site, même après retour de la connexion. | `parcours` : échec puis rattrapage |

## Ce que couvre chaque niveau

**`statique.test.js`** — lecture des fichiers, sans navigateur. Cohérence du
pré-cache, intégrité des données exportées (temps de trajet, répartition des
cotations, fichiers `routes/` référencés), seuils de contraste WCAG calculés
sur les jetons réels, échappement HTML et filtrage d'URL, structure des pages
(un seul `<h1>`, CSP présente, aucun script inline).

**`tests/parcours/*.test.js`** — comportement réel dans Chromium. Démarrage sans
erreur ni violation CSP, filtre par fourchette de cotation, contenu des
fiches, bascule des tris du détail des voies, résilience réseau (échec, rattrapage, bandeau hors-ligne, rechargement
hors ligne complet), focus clavier, respect de `prefers-reduced-motion`, et
injection via des données piégées. Un fichier par thème :

| Fichier | Contenu |
|---|---|
| `carte` | chargement de la carte, lieux publiés, légende, attribution OpenStreetMap |
| `filtres` | gîte, pratique, type de voie, cotation, épurer, recherche |
| `mobile` | affichage mobile, cibles tactiles |
| `navigation` | fiches falaise, navigation directe, liens d'accès |
| `navigation-historique-bureau`, `navigation-historique-mobile` | l'URL suit la fiche (`?falaise=<slug>`) |
| `hors-ligne` | résilience réseau, pré-téléchargement |
| `service-worker` | première visite sur Chromium, Firefox et WebKit, installation tolérante, bannière de mise à jour |
| `cercles` | pixels réellement peints des cercles de secteurs (disque et contour) sur Chromium, Firefox et WebKit |
| `accessibilite` | focus, mouvement réduit, données piégées |
| `csp` | aucune violation de CSP sur un parcours complet |
| `composants` | `<bouton-gps>` et `<poignee-fiche>` |

**Parallélisme.** `npm run test:parcours` lance les fichiers sur 2 processus
(`--test-concurrency=2`) : 362 s en série, environ 220 s ainsi. Chaque fichier
démarre son propre serveur (port 0) et son propre Chromium, sans rien partager.
Mesuré en lots équilibrés : 4 processus donnent environ 135 s mais ont échoué
une fois sur trois (délais de 30 s au démarrage d'une page), 8 processus
saturent la machine (tests 2,3 fois plus lents). Ne pas dépasser 2 sans
mesurer de nouveau. Un nouveau fichier de parcours est repris tout seul par le
glob `tests/parcours/*.test.js`.

## Contraintes

- **Connexion requise pour `test:parcours`** : le style du fond vient
  d'OpenFreeMap. Sans réseau, `attendreCarte` échoue en 30 s.
- **Chromium** est téléchargé une fois par `npm install` (cache partagé entre
  projets, `~/AppData/Local/ms-playwright`).
- Playwright est une **dépendance de test uniquement**. Le site lui-même reste
  sans dépendance et sans étape de build : GitHub Pages le sert tel quel.

## Ajouter un test

Le réflexe utile : quand une régression est constatée, écrire d'abord le test
qui la reproduit, vérifier qu'il **échoue**, puis corriger. Un test qui n'a
jamais échoué ne prouve rien — les assertions de cette suite ont toutes été
validées en réintroduisant volontairement le bug correspondant.

Les falaises étant peintes dans une couche native MapLibre (aucun élément DOM
à cliquer), passer par les aides de `aide-carte.js` : `exposerCarte`,
`attendreCarte`, `ouvrirFalaise`, et les repères nommés de `REPERES`.

Un test de parcours va dans le fichier de son thème (`tests/parcours/`). Un
fichier est autonome : il lance son propre serveur et son navigateur dans ses
hooks `before`/`after`, comme ses voisins (copier l'en-tête d'un fichier
existant). Garder un fichier sous 60 s environ : la durée totale est bornée
par le plus long.
