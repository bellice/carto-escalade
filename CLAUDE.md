# Règles du projet

Topo d'escalade statique (tokelau.fr, GitHub Pages). Ce fichier documente les
contraintes transversales, rattachées à aucune ligne de code précise — les
contraintes locales (pourquoi cette valeur, ce piège CSP, ce couplage entre
deux fichiers) restent en commentaire au plus près du code qu'elles
protègent, pas ici.

## Contraintes techniques

- **Pas d'icônes.** Le vocabulaire visuel du site est textuel (mono, badges,
  pastilles de couleur), jamais en pictogrammes.
- **Cibles tactiles 44px minimum** sur pointeur grossier (`@media
  (pointer: coarse)`), partout où une action est cliquable.
- **Site sans dépendance.** Le dépôt est la source commentée. Le déploiement
  (`.github/workflows/pages.yml`) retire les commentaires du JS, du CSS et du
  HTML avec `outils/construire-site.js` (Node seul), et rien d'autre : pas de
  bundler, pas de transpileur, pas de renommage, pas de `node_modules` en
  production. MapLibre est copié dans `assets/vendor/maplibre/` (jamais chargé
  depuis un CDN), publié tel quel ; mise à jour : docs/maplibre.md. Les exclusions sont
  dans `_config.yml`. Les commentaires pèsent
  plus que le code sur le fil, d'où cette étape ; ils restent la
  documentation du dépôt, on n'y renonce pas pour gagner des octets.
- **Tests avant tout push.** `test:statique` (structure du dépôt,
  `_config.yml`, service worker, ~2 s) à chaque push. `test:parcours`
  (Playwright, bout en bout, ~3 min 40) dès que le push touche `assets/`, un
  `index.html` ou un `data.geojson` ; inutile pour un changement de doc seul.

## Composants et JavaScript

Texte complet : [docs/regles.md](docs/regles.md).

- **Custom Elements sans Shadow DOM par défaut.** Le Shadow DOM n'est permis
  que si les conditions a à d de docs/regles.md sont réunies.
- **Accueil fonctionnel sans JS.** Les pages carte font exception, documentée :
  `<noscript>` et liste statique des secteurs.

## Écriture

- **Aucune mention de Claude ou Anthropic** dans un commit, une PR, ou le
  contenu publié du site. Un garde-fou mécanique bloque les commits/PR
  concernés (`.claude/hooks/bloquer-mention-ia.sh`) ; il ne couvre pas
  `git commit -F fichier` (limite connue, acceptée : ce dépôt n'utilise pas
  cette forme).
- **Style non-IA dans toute prose écrite pour le site** (pages, commentaires
  compris) : pas de tournure « n'est pas X, c'est Y », pas de tiret comme
  chute de phrase. Un tiret double reste légitime pour un aparté technique
  factuel (une mesure, un renvoi vers un autre fichier) — voir le grand
  ménage de septembre 2026 dans l'historique git pour des exemples des deux
  cas.
- **Commentaires HTML/CSS concis.** Un commentaire qui empêche une
  régression silencieuse (piège CSP, couplage entre ce HTML et un
  sélecteur JS/CSS ailleurs, une mesure qui justifie une valeur qui a
  l'air arbitraire) reste dans le fichier — mais dit le fait, pas
  l'historique de la réflexion qui y a mené. Pas de mots ou phrases entières
  en MAJUSCULES pour l'emphase (sauf acronyme réel : CSP, WCAG, DOM...) ;
  une majuscule ne remplace pas une reformulation plus courte.
- Un choix de mot ou de formulation (pourquoi ce texte plutôt qu'un autre)
  documenté dans [redaction.html](redaction.html), pas en commentaire dans
  le HTML — sauf si sa perte casserait autre chose qu'une phrase.

## Attribution

Aucune ligne d'attribution (`Co-Authored-By`, etc.) dans les commits ou PR.
