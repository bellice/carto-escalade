// navigation.test.js — parcours réels dans un navigateur : fiches falaise, navigation directe, liens d'accès.
// Un fichier par thème : node les lance en parallèle (voir tests/LISEZMOI.md).
// Nécessite une connexion : le style du fond de carte vient d'OpenFreeMap.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

import { slugFalaise } from '../../assets/js/donnees.js';
import { demarrerServeur } from '../serveur.js';
import {
  REPERES, CHEMIN_SORTIE, exposerCarte, attendreCarte, ouvrirFalaise, nouveauContexte,
} from '../aide-carte.js';

let serveur;
let navigateur;

before(async () => {
  serveur = await demarrerServeur();
  navigateur = await chromium.launch({ args: ['--no-sandbox'] });
});

after(async () => {
  await navigateur?.close();
  await serveur?.arreter();
});

// La colonne de hauteur change de LIBELLÉ selon le secteur, et c'est tout
// l'enjeu : « Hauteur 20 m » se lit en corde sur une couenne, « Paroi 130 m »
// ne se confond avec aucune longueur sur une grande voie. Le test statique
// couvre la règle ; celui-ci vérifie qu'elle atteint bien l'écran.
describe('Hauteur sur la fiche', () => {
  for (const [quoi, repere, attendu] of [
    ['couennes seules', REPERES.lesRoches, 'Hauteur'],
    ['grandes voies', REPERES.chironne, 'Paroi'],
  ]) {
    test(`${quoi} : la colonne s'intitule « ${attendu} »`, { timeout: 90000 }, async () => {
      const { contexte, page } = await nouveauContexte(navigateur, { viewport: { width: 390, height: 844 } });
      try {
        await exposerCarte(page);
        await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
        await attendreCarte(page);
        await ouvrirFalaise(page, repere);

        const r = await page.evaluate(() => {
          const bloc = document.querySelector('.popup .fiche-infos-cols');
          const cols = [...(bloc?.querySelectorAll('.col') || [])].map((e) => ({
            label: e.querySelector('.col-label')?.textContent,
            valeur: e.querySelector('.col-valeur')?.textContent,
          }));
          return {
            cols,
            // Quatre colonnes doivent tenir sans pousser la fiche à défiler
            // latéralement : mesuré à 390px, elles tiennent sur une ligne.
            deborde: bloc ? bloc.scrollWidth > bloc.clientWidth + 1 : false,
          };
        });

        const hauteur = r.cols.find((c) => c.label === 'Hauteur' || c.label === 'Paroi');
        assert.ok(hauteur, `${repere.nom} : aucune colonne de hauteur — le champ est-il exporté ?`);
        assert.equal(hauteur.label, attendu,
          `${repere.nom} : intitulé « ${hauteur.label} » au lieu de « ${attendu} ». ` +
          'Sur une grande voie, « Hauteur » laisserait croire à une longueur de corde.');
        assert.match(hauteur.valeur, /^\d+ m$/, `Valeur inattendue : « ${hauteur.valeur} »`);
        assert.equal(r.deborde, false, 'Les colonnes débordent horizontalement');
      } finally {
        await contexte.close();
      }
    });
  }
});

// Itinéraire : le schéma geo: ouvre les applis de navigation sur Android mais
// ne fait rien sur iOS ; Apple Plans s'y ouvre par un lien https.
describe('Lien Itinéraire selon l\u2019appareil', () => {
  const cas = [
    { nom: 'iPhone', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1', attendu: /^https:\/\/maps\.apple\.com\/\?daddr=[\d.,-]+&dirflg=d&q=/ },
    { nom: 'Android', ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36', attendu: /^geo:[\d.,-]+\?q=/ },
  ];
  for (const { nom, ua, attendu } of cas) {
    test(`${nom} : lien d'itinéraire adapté`, { timeout: 90000 }, async () => {
      const contexte = await navigateur.newContext({
        userAgent: ua, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block',
      });
      const page = await contexte.newPage();
      try {
        await exposerCarte(page);
        await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
        await attendreCarte(page);
        await ouvrirFalaise(page, REPERES.laTour);
        const href = await page.evaluate(() => {
          const a = Array.from(document.querySelectorAll('.popup a.btn-primary')).find((e) => /Itinéraire/.test(e.textContent));
          return a?.getAttribute('href');
        });
        assert.match(href, attendu, `${nom} : href = ${href}`);
      } finally {
        await contexte.close();
      }
    });
  }
});

describe('Fiche falaise', () => {
  test('affiche les métadonnées, l\'histogramme et la référence topo', { timeout: 90000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);
      await ouvrirFalaise(page, REPERES.lesRoches);

      const fiche = await page.evaluate(() => ({
        titre: document.querySelector('.popup h3')?.textContent,
        colonnes: Array.from(document.querySelectorAll('.col-label')).map((e) => e.textContent),
        cases: document.querySelectorAll('.histo-case').length,
        groupes: Array.from(document.querySelectorAll('.fiche-groupe-titre')).map((e) => e.textContent),
        badgesPage: Array.from(document.querySelectorAll('.topo-page-badge')).map((e) => e.textContent),
        libelleAchat: document.querySelector('.topo-achat')?.textContent,
        aria: document.querySelector('.voies-histo')?.getAttribute('aria-label'),
      }));

      assert.equal(fiche.titre, 'Les Roches');
      // « Hauteur » s'intercale entre Grimpe et Roche : Les Roches n'a que des
      // couennes, d'où ce libellé plutôt que « Paroi » (voir colonneHauteur).
      // L'ORDRE compte et reste figé ici : Voies d'abord (le chiffre qui fait
      // choisir un site), puis le style, puis la hauteur, puis la roche.
      assert.deepEqual(fiche.colonnes, ['Voies', 'Grimpe', 'Hauteur', 'Roche']);
      assert.equal(fiche.cases, 44, 'Une case par voie sportive');
      assert.deepEqual(fiche.groupes, ['Accès', 'Topo papier', 'Pour aller plus loin']);
      assert.deepEqual(fiche.badgesPage, ['p. 34']);
      assert.equal(fiche.libelleAchat, 'Acheter ce topo',
        'Le libellé doit refléter le type de source (payant / brochure gratuite)');

      // Redondance textuelle exigée par WCAG 1.4.1 : la distinction
      // couenne / grande voie ne doit pas exister QUE dans la couleur.
      assert.match(fiche.aria, /couennes?/,
        'La répartition doit être énoncée dans le résumé accessible');
    } finally {
      await contexte.close();
    }
  });

  test('le détail des voies bascule entre tri cotation et tri position', { timeout: 90000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);
      await ouvrirFalaise(page, REPERES.laTour); // mixte couennes + grandes voies

      await page.click('.btn-voir-detail-voies');
      await page.waitForSelector('.detail-voies-liste', { timeout: 10000 });

      const cotation = await page.evaluate(() => ({
        // Scopé à .detail-voies-tri : .btn-tri-voies est aussi la classe des
        // boutons "Type de voie" de la légende (même grammaire visuelle,
        // voir assets/css/) — un querySelector non scopé risquerait de
        // retomber sur eux plutôt que sur le tri de CETTE fiche.
        actif: document.querySelector('.detail-voies-tri .btn-tri-voies.actif')?.dataset.tri,
        sousLignes: document.querySelectorAll('.detail-voie-longueur').length,
      }));
      assert.equal(cotation.actif, 'cotation', 'Le tri par cotation est le défaut');
      assert.equal(cotation.sousLignes, 0,
        'Le tri cotation ne doit pas éclater les grandes voies en longueurs');

      await page.click('.btn-tri-voies[data-tri="position"]');
      await page.waitForTimeout(300);

      const position = await page.evaluate(() => ({
        // Scopé à .detail-voies-tri : .btn-tri-voies est aussi la classe des
        // boutons "Type de voie" de la légende (même grammaire visuelle,
        // voir assets/css/) — un querySelector non scopé risquerait de
        // retomber sur eux plutôt que sur le tri de CETTE fiche.
        actif: document.querySelector('.detail-voies-tri .btn-tri-voies.actif')?.dataset.tri,
        sousLignes: document.querySelectorAll('.detail-voie-longueur').length,
      }));
      assert.equal(position.actif, 'position');
      assert.ok(position.sousLignes > 0,
        'Le tri position doit détailler les longueurs des grandes voies');

      await page.click('.btn-retour-fiche');
      await page.waitForTimeout(300);
      const retour = await page.evaluate(() => Boolean(document.querySelector('.voies-histo')));
      assert.equal(retour, true, 'Le retour doit ramener à l\'histogramme');
    } finally {
      await contexte.close();
    }
  });

  test('le détail des voies ne liste que les voies des filtres actifs', { timeout: 90000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);
      await ouvrirFalaise(page, REPERES.laTour); // mixte couennes + grandes voies

      await page.click('.btn-voir-detail-voies');
      await page.waitForSelector('.detail-voies-liste', { timeout: 10000 });
      const lire = () => page.evaluate(() => ({
        titre: document.querySelector('.detail-voies-titre')?.textContent,
        lignes: document.querySelectorAll('.detail-voies-liste .detail-voie:not(.detail-voie-entete-colonnes)').length,
        couennes: document.querySelectorAll('.detail-voies-liste .histo-swatch.couenne').length,
        gv: document.querySelectorAll('.detail-voies-liste .histo-swatch.gv').length,
      }));
      const toutes = await lire();
      assert.ok(toutes.couennes > 0 && toutes.gv > 0, 'jeu de données inadapté : La Tour doit être mixte');
      assert.match(toutes.titre, /^\d+ voies?$/, 'sans filtre, pas de « sur N »');

      // Le filtre change pendant que le détail est ouvert : la liste suit.
      await page.check('#legende-type-voie [data-type-voie="gv"]');
      await page.waitForTimeout(600);
      const gv = await lire();
      assert.equal(gv.couennes, 0);
      assert.equal(gv.gv, toutes.gv);
      // Les carrés ne marquent que les sportives : trad et artif en grande voie
      // s'ajoutent aux lignes sans carré.
      assert.equal(gv.titre, `${gv.lignes} voie${gv.lignes > 1 ? 's' : ''} sur ${toutes.lignes}`);
      assert.ok(gv.lignes >= gv.gv && gv.lignes < toutes.lignes);

      // Couenne : l'autre moitié.
      await page.check('#legende-type-voie [data-type-voie="couenne"]');
      await page.waitForTimeout(600);
      const couenne = await lire();
      assert.equal(couenne.gv, 0);
      assert.equal(couenne.couennes, toutes.couennes);

      // Retour à Tous : la liste complète revient.
      await page.check('#legende-type-voie [data-type-voie="aucun"]');
      await page.waitForTimeout(600);
      assert.deepEqual(await lire(), toutes);
    } finally {
      await contexte.close();
    }
  });
});

// Deux façons d'atteindre une falaise sans passer par le champ de recherche.
// Toutes deux sont dans le chemin de démarrage (carte.js, ouvrirLienProfond
// et ajouterLabelsDeSite) : elles s'exécutent une fois, au chargement, et un
// échec y est silencieux — la carte s'affiche normalement, simplement pas là
// où on l'attendait.
describe('Navigation directe', () => {
  // Le lien produit par « Partager » est la façon dont un secteur circule
  // dans le club. L'URL n'est pas fabriquée par le test : on relève celle que
  // le bouton transmet réellement à navigator.share (remplacé par un espion),
  // sinon on ne testerait que sa propre idée du format.
  test('un lien partagé rouvre la fiche de la bonne falaise', { timeout: 90000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur);
    let lien;
    let nomAttendu;
    let slugAttendu;
    try {
      await page.addInitScript(() => {
        navigator.share = (donnees) => { window.__lienPartage = donnees.url; return Promise.resolve(); };
      });
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);
      await ouvrirFalaise(page, REPERES.laTour);

      const partage = await page.evaluate(() => {
        const btn = document.querySelector('.popup .btn-partager');
        if (!btn) return null;
        btn.click();
        return { nom: document.querySelector('.popup h3')?.textContent, cle: btn.dataset.cle, url: window.__lienPartage };
      });
      assert.ok(partage, 'Pas de bouton « Partager » dans la fiche');
      assert.ok(partage.url, 'Le bouton « Partager » n’a rien transmis à navigator.share');
      const [nom, secteur] = partage.cle.split('::');
      slugAttendu = slugFalaise(nom, secteur);
      assert.equal(new URL(partage.url).searchParams.get('falaise'), slugAttendu,
        'Le lien partagé doit porter le slug, pas la clé nom::secteur');
      lien = new URL(partage.url).pathname + new URL(partage.url).search;
      nomAttendu = partage.nom;
    } finally {
      await contexte.close();
    }

    const { contexte: contexte2, page: page2, erreurs } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page2);
      await page2.goto(serveur.base + lien, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page2);
      await page2.waitForSelector('.popup h3', { timeout: 15000 });

      const titre = await page2.textContent('.popup h3');
      assert.equal(titre, nomAttendu, 'Le lien partagé n\'ouvre pas la bonne fiche');
      assert.deepEqual(erreurs, [], 'Erreurs JavaScript détectées');
    } finally {
      await contexte2.close();
    }
  });

  // Le nom de site est le seul repère qui cadre sur PLUSIEURS falaises d'un
  // coup ; rien d'autre dans la suite ne l'active.
  //
  // La caméra est délibérément envoyée AILLEURS entre la sélection du libellé
  // et le clic : sans ce détour, la première version de ce test passait
  // encore après suppression du fitBounds du gestionnaire — le site restait
  // dans le cadre de la vue d'ensemble, donc l'assertion ne mesurait rien.
  // Le clic reste possible hors écran, le marqueur MapLibre restant dans le
  // DOM quelle que soit la position de la caméra.
  test('cliquer un nom de site cadre sur toutes ses falaises', { timeout: 90000 }, async () => {
    const { contexte, page, erreurs } = await nouveauContexte(navigateur);

    // Les falaises d'un site donné sont-elles toutes dans le cadre courant ?
    const cadreContient = (nomSite) => page.evaluate(async (s) => {
      const geo = await (await fetch('data.geojson')).json();
      const bornes = window.__carteTest.getBounds();
      const points = geo.features
        .filter((f) => f.properties.categorie === 'falaise' && f.properties.site === s)
        .map((f) => f.geometry.coordinates);
      return { nb: points.length, toutes: points.every((c) => bornes.contains(c)), aucune: points.every((c) => !bornes.contains(c)) };
    }, nomSite);

    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);

      // Les noms de site disparaissent au-delà de ZOOM_LABELS_SECTEUR (15) :
      // c'est la vue d'ensemble qu'il faut pour en trouver un.
      await page.evaluate(() => window.__carteTest.jumpTo({ zoom: 11 }));
      await page.waitForTimeout(800);

      const site = await page.evaluate(() => {
        const el = Array.from(document.querySelectorAll('.label-site'))
          .find((e) => !e.classList.contains('masque') && e.offsetWidth > 0);
        return el ? el.textContent : null;
      });
      assert.ok(site, 'Aucun nom de site visible en vue d ensemble');

      // Détour : on se pose sur la falaise la plus éloignée du site visé.
      await page.evaluate(async (s) => {
        const geo = await (await fetch('data.geojson')).json();
        const falaises = geo.features.filter((f) => f.properties.categorie === 'falaise');
        const [lon0, lat0] = falaises.find((f) => f.properties.site === s).geometry.coordinates;
        const distance = (c) => (c[0] - lon0) ** 2 + (c[1] - lat0) ** 2;
        const loin = falaises.map((f) => f.geometry.coordinates).sort((a, b) => distance(b) - distance(a))[0];
        window.__carteTest.jumpTo({ center: loin, zoom: 14 });
      }, site);
      await page.waitForTimeout(600);

      const depart = await cadreContient(site);
      assert.ok(depart.nb > 0, `Site ${site} introuvable dans data.geojson`);
      assert.equal(depart.aucune, true, `Le détour n a pas sorti ${site} du cadre : le test ne mesurerait rien`);

      await page.evaluate((s) => {
        Array.from(document.querySelectorAll('.label-site')).find((e) => e.textContent === s).click();
      }, site);
      await page.waitForTimeout(1800); // fitBounds animé

      const arrivee = await cadreContient(site);
      assert.equal(arrivee.toutes, true,
        `Les ${depart.nb} falaises de ${site} ne sont pas revenues dans le cadre après le clic`);
      assert.deepEqual(erreurs, [], 'Erreurs JavaScript détectées');
    } finally {
      await contexte.close();
    }
  });

  // Un secteur affiche un point + cercle (couche native, jamais de marqueur
  // DOM) ET un nom en dessous dès ZOOM_LABELS_SECTEUR (15) : ce test vérifie
  // que cliquer CE nom ouvre la fiche de la falaise qu'il désigne, comme un
  // clic direct sur son cercle (voir ouvrirFalaise, appelé par les deux
  // chemins avec la même cle).
  test('cliquer le nom d’un secteur ouvre sa fiche', { timeout: 90000 }, async () => {
    const { contexte, page, erreurs } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);

      await page.evaluate((c) => window.__carteTest.jumpTo({ center: c, zoom: 16 }), REPERES.lesRoches.coord);
      await page.waitForTimeout(800);

      const trouve = await page.evaluate((nom) => {
        const el = Array.from(document.querySelectorAll('.label-secteur'))
          .find((e) => e.textContent === nom && !e.classList.contains('masque') && e.offsetWidth > 0);
        return el ? el.getAttribute('role') : null;
      }, REPERES.lesRoches.nom);
      assert.equal(trouve, 'button', `Étiquette « ${REPERES.lesRoches.nom} » introuvable, masquée, ou sans role=button`);

      await page.evaluate((nom) => {
        Array.from(document.querySelectorAll('.label-secteur')).find((e) => e.textContent === nom).click();
      }, REPERES.lesRoches.nom);
      await page.waitForSelector('.popup h3', { timeout: 10000 });
      const titre = await page.textContent('.popup h3');
      assert.equal(titre, REPERES.lesRoches.nom, 'Le clic sur le nom du secteur n’ouvre pas la bonne fiche');
      assert.deepEqual(erreurs, [], 'Erreurs JavaScript détectées');
    } finally {
      await contexte.close();
    }
  });

  // Sous ZOOM_LABELS_SECTEUR (15), les secteurs ne sont pas encore nommés
  // individuellement : cliquer un cercle zoome sur CE point précis (flyTo),
  // plutôt que d'ouvrir directement une fiche qu'on n'a pas vraiment choisie
  // parmi des cercles encore serrés, ou de cadrer sur tout le site (l'un des
  // deux menait à une animation désorientante sur un site étalé, la caméra
  // sautant loin du cercle cliqué — constaté en usage réel). Le seuil
  // franchi, un clic suivant au même endroit ouvre la fiche. La Tour
  // appartient à Saoû II (24 falaises, donc pas un cas trivial à une seule
  // falaise).
  test('cliquer un cercle sous ZOOM_LABELS_SECTEUR zoome sur ce point, puis ouvre sa fiche', { timeout: 90000 }, async () => {
    const { contexte, page, erreurs } = await nouveauContexte(navigateur);

    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);

      await page.evaluate((c) => window.__carteTest.jumpTo({ center: c, zoom: 14 }), REPERES.laTour.coord);
      await page.waitForTimeout(600);

      const cliquerLaTour = () => page.evaluate((c) => {
        const point = window.__carteTest.project(c);
        const boite = [[point.x - 12, point.y - 12], [point.x + 12, point.y + 12]];
        if (!window.__carteTest.queryRenderedFeatures(boite, { layers: ['falaises'] }).length) return false;
        const canvas = window.__carteTest.getCanvas();
        const cadre = canvas.getBoundingClientRect();
        const commun = { bubbles: true, clientX: cadre.left + point.x, clientY: cadre.top + point.y, button: 0 };
        for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
          canvas.dispatchEvent(new MouseEvent(type, commun));
        }
        return true;
      }, REPERES.laTour.coord);

      assert.ok(await cliquerLaTour(), 'La Tour introuvable au clic à zoom 14');
      await page.waitForTimeout(1800); // flyTo animé

      let popupOuverte = await page.evaluate(() => Boolean(document.querySelector('.popup')));
      assert.equal(popupOuverte, false, 'Une fiche s’est ouverte alors que le zoom était sous ZOOM_LABELS_SECTEUR');
      const zoomApres1erClic = await page.evaluate(() => window.__carteTest.getZoom());
      assert.ok(zoomApres1erClic >= 15, `Le clic n'a pas zoomé jusqu'à ZOOM_LABELS_SECTEUR (zoom=${zoomApres1erClic})`);
      const distance = await page.evaluate((c) => {
        const centre = window.__carteTest.getCenter();
        return Math.hypot(centre.lng - c[0], centre.lat - c[1]);
      }, REPERES.laTour.coord);
      assert.ok(distance < 0.01, `La caméra ne s'est pas centrée sur le point cliqué (écart=${distance})`);

      // Le seuil franchi, un clic suivant au même endroit ouvre la fiche.
      assert.ok(await cliquerLaTour(), 'La Tour introuvable au 2e clic');
      await page.waitForSelector('.popup h3', { timeout: 10000 });
      const titre = await page.textContent('.popup h3');
      assert.equal(titre, REPERES.laTour.nom, 'Le 2e clic n’ouvre pas la fiche de La Tour');
      assert.deepEqual(erreurs, [], 'Erreurs JavaScript détectées');
    } finally {
      await contexte.close();
    }
  });
});

// Ménage des jetons : la rose des vents suit l'échelle typographique, et le
// survol du bouton primaire reste dans la teinte du bouton (--forest-dark) au
// lieu d'emprunter celle des parkings (--teal-dark).
describe('Fiche falaise : rose des vents et bouton primaire', () => {
  test('libellés de la rose sur les paliers --fs-*, survol en --forest-dark', { timeout: 90000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);
      await ouvrirFalaise(page, REPERES.laTour);
      await page.waitForSelector('.popup .rose-vents', { timeout: 10000 });

      // Valeurs de référence lues à travers le navigateur : une variable CSS
      // se résout en pixels ou en couleur seulement une fois posée sur un élément.
      const mesure = await page.evaluate(() => {
        const resoudre = (propriete, valeur) => {
          const el = document.createElement('span');
          el.style[propriete] = valeur;
          document.body.appendChild(el);
          const calcule = getComputedStyle(el)[propriete];
          el.remove();
          return calcule;
        };
        const labels = Array.from(document.querySelectorAll('.popup .rose-vents-label'));
        return {
          nbLabels: labels.length,
          tailles: labels.map((l) => ({ actif: l.classList.contains('rose-vents-label-actif'), taille: getComputedStyle(l).fontSize })),
          fs2xs: resoudre('fontSize', 'var(--fs-2xs)'),
          fsXs: resoudre('fontSize', 'var(--fs-xs)'),
          forestDark: resoudre('backgroundColor', 'var(--forest-dark)'),
          tealDark: resoudre('backgroundColor', 'var(--teal-dark)'),
        };
      });
      assert.ok(mesure.nbLabels > 0, 'aucun libellé de rose des vents dans la fiche');
      for (const { actif, taille } of mesure.tailles) {
        assert.equal(taille, actif ? mesure.fsXs : mesure.fs2xs,
          `libellé ${actif ? 'actif' : 'inactif'} de la rose : ${taille}, attendu ${actif ? mesure.fsXs : mesure.fs2xs}`);
      }

      await page.hover('.popup a.btn-primary');
      await page.waitForTimeout(300);
      const survol = await page.evaluate(() => getComputedStyle(document.querySelector('.popup a.btn-primary')).backgroundColor);
      assert.equal(survol, mesure.forestDark, `survol du bouton primaire : ${survol}, attendu --forest-dark ${mesure.forestDark}`);
      assert.notEqual(survol, mesure.tealDark, 'le survol emprunte la couleur des parkings');
    } finally {
      await contexte.close();
    }
  });
});
