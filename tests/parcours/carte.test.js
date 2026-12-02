// carte.test.js — parcours réels dans un navigateur : chargement de la carte, lieux publiés, légende, attribution OpenStreetMap.
// Un fichier par thème : node les lance en parallèle (voir tests/LISEZMOI.md).
// Nécessite une connexion : le style du fond de carte vient d'OpenFreeMap.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

import { demarrerServeur } from '../serveur.js';
import {
  trouverLieux, REPERES, CHEMIN_SORTIE, exposerCarte, attendreCarte, nouveauContexte,
} from '../aide-carte.js';

const LIEUX = await trouverLieux();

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

// Les parcours détaillés du reste du fichier se jouent sur la Drôme, dont les
// REPERES sont des falaises précises. Ici, un seul test par lieu : la carte
// s'ouvre-t-elle ? C'est ce qui manquerait le jour où un lieu est ajouté — sa
// page dupliquée peut très bien pointer sur le mauvais data.geojson ou avoir
// perdu une directive CSP, et rien d'autre dans la suite ne le verrait.
describe('Chaque lieu publié démarre', () => {
  for (const lieu of LIEUX) {
    test(`${lieu} : la carte s'ouvre et peint ses falaises`, { timeout: 90000 }, async () => {
      const { contexte, page, erreurs, violationsCsp } = await nouveauContexte(navigateur);
      try {
        await exposerCarte(page);
        await page.goto(`${serveur.base}/lieux/${lieu}/index.html`, { waitUntil: 'domcontentloaded' });
        await attendreCarte(page);

        const etat = await page.evaluate(() => ({
          style: window.__carteTest.isStyleLoaded(),
          falaises: window.__carteTest.queryRenderedFeatures({ layers: ['falaises'] }).length,
        }));
        assert.equal(etat.style, true, `${lieu} : le style du fond n'est pas chargé (CSP ? réseau ?)`);
        assert.ok(etat.falaises > 0, `${lieu} : aucune falaise peinte — data.geojson bien rattaché ?`);
        assert.deepEqual(violationsCsp, [], `${lieu} : violations CSP`);
        assert.deepEqual(erreurs, [], `${lieu} : erreurs JavaScript`);
      } finally {
        await contexte.close();
      }
    });
  }
});

describe('Démarrage', () => {
  test('la carte se charge sans erreur ni violation CSP', { timeout: 90000 }, async () => {
    const { contexte, page, erreurs, violationsCsp } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);

      // Régression possible : une directive CSP trop stricte bloque le worker
      // MapLibre et laisse la carte vide, SANS violation visible dans la page.
      // D'où la vérification directe de l'état du style plutôt que la seule
      // absence d'erreurs.
      const styleCharge = await page.evaluate(() => window.__carteTest.isStyleLoaded());
      assert.equal(styleCharge, true, 'Le style du fond n\'est pas chargé (CSP ? réseau ?)');

      const nbFalaises = await page.evaluate(
        () => window.__carteTest.queryRenderedFeatures({ layers: ['falaises'] }).length
      );
      assert.ok(nbFalaises > 0, 'Aucune falaise peinte sur la carte');

      assert.deepEqual(violationsCsp, [], 'Violations CSP détectées');
      assert.deepEqual(erreurs, [], 'Erreurs JavaScript détectées');
    } finally {
      await contexte.close();
    }
  });

  // Régression réelle : une reconstruction de la base vide le cache des temps
  // de trajet, trajet_gite_min repasse à null, et ce curseur disparaît de
  // l'interface sans le moindre message. statique.test.js couvre la donnée ;
  // ici on couvre le fait qu'elle atteint bien l'écran.
  test('le curseur « trajet depuis le gîte » est proposé', { timeout: 90000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);

      const filtre = await page.evaluate(() => {
        const bloc = document.getElementById('legende-temps');
        const curseur = document.getElementById('filtre-temps');
        return {
          visible: bloc ? !bloc.hidden : false,
          min: curseur?.min,
          max: curseur?.max,
        };
      });
      assert.equal(filtre.visible, true,
        'Curseur absent : trajet_gite_min probablement null (relancer refresh_trajet_gite.py)');
      assert.ok(Number(filtre.max) > Number(filtre.min), 'Bornes du curseur incohérentes');
    } finally {
      await contexte.close();
    }
  });
});

// Un point de la carte est un couple site+secteur, pas une falaise : 111 points
// pour 37 noms de falaise en Drôme, 60 pour 10 en Bretagne. La légende annonçait
// « Falaises », faux d'un facteur 3 à 6 — même erreur que le « 111 falaises »
// corrigé sur l'accueil.
// Test NAVIGATEUR et non statique : construireLegendeFalaises (symboles.js)
// réécrit ce bloc à chaque changement de mode. Corriger le libellé dans le HTML
// des pages ne changeait rien — piège vérifié en le faisant.
// Code partagé par tous les lieux (symboles.js) : la Drôme suffit.
describe('Vocabulaire de la légende', () => {
  for (const lieu of ['vallee-drome-diois']) {
    test(`${lieu} : la légende dit « Secteurs », dans tous les modes`, { timeout: 90000 }, async () => {
      const { contexte, page } = await nouveauContexte(navigateur, { viewport: { width: 390, height: 844 } });
      try {
        await exposerCarte(page);
        await page.goto(`${serveur.base}/lieux/${lieu}/index.html`, { waitUntil: 'domcontentloaded' });
        await attendreCarte(page);
        await page.waitForTimeout(700);

        const fautifs = await page.evaluate(async () => {
          const cleTexte = () => document.querySelector('#cle-falaises-zone .cle')?.textContent.trim() || '';
          const mauvais = [];
          // "Type de voie" : choix Tous / Couenne / Grande voie — .click() déclenche
          // le même écouteur qu'un vrai clic, peu importe que le panneau
          // Filtres soit visuellement actif ou non sur ce viewport mobile.
          for (const case_ of document.querySelectorAll('#legende-type-voie input')) {
            case_.click();
            await new Promise((r) => setTimeout(r, 200));
            const texte = cleTexte();
            if (!/secteur/i.test(texte)) mauvais.push(`${case_.dataset.typeVoie} → « ${texte} »`);
          }
          // "Cotation des voies" : filtre indépendant réglé par ses deux
          // bornes (voir appliquerFiltreCotation, carte.js) — absent si cette
          // sortie n'a aucune cotation exploitable (voir preparerFourchette,
          // qui retire #legende-cotation entier). Y toucher ne doit pas casser
          // la clé de légende (toujours « Secteurs »).
          const min = document.getElementById('cotation-min');
          if (min && min.options.length) {
            min.dispatchEvent(new Event('change', { bubbles: true }));
            await new Promise((r) => setTimeout(r, 200));
            const texte = cleTexte();
            if (!/secteur/i.test(texte)) mauvais.push(`cotation → « ${texte} »`);
          }
          return mauvais;
        });
        assert.deepEqual(fautifs, [],
          `${lieu} : la clé de légende ne parle pas de secteurs — ${fautifs.join(', ')}`);
      } finally {
        await contexte.close();
      }
    });
  }
});

// Le fond de carte vient d'OpenStreetMap (ODbL) : le crédit doit se lire sans
// clic quand la carte apparaît. MapLibre le replie à la première interaction ;
// un repli forcé au chargement le cachait derrière le bouton « i ».
describe('Attribution OpenStreetMap', () => {
  for (const vue of [
    { nom: 'mobile', options: { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } },
    { nom: 'bureau', options: { viewport: { width: 1280, height: 900 } } },
  ]) {
    test(`le crédit OpenStreetMap est lisible au chargement (${vue.nom}), puis se replie à la 1re interaction`,
      { timeout: 90000 }, async () => {
        const { contexte, page } = await nouveauContexte(navigateur, vue.options);
        try {
          await exposerCarte(page);
          await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
          await attendreCarte(page);
          const lire = () => page.evaluate(() => {
            const inner = document.querySelector('.maplibregl-ctrl-attrib-inner');
            const r = inner.getBoundingClientRect();
            const lien = [...inner.querySelectorAll('a')].find((a) => /openstreetmap\.org\/copyright/.test(a.href));
            return { largeur: r.width, texte: inner.textContent, lien: Boolean(lien) };
          });
          const arrivee = await lire();
          assert.ok(arrivee.largeur > 0, 'Le crédit est masqué à l\'arrivée : il faut un clic pour le lire');
          assert.match(arrivee.texte, /OpenStreetMap/);
          assert.ok(arrivee.lien, 'Le crédit doit renvoyer vers openstreetmap.org/copyright (mention de la licence ODbL)');

          const { width, height } = page.viewportSize();
          await page.mouse.move(width / 2, height / 3);
          await page.mouse.down();
          await page.mouse.move(width / 2 + 60, height / 3 + 30, { steps: 6 });
          await page.mouse.up();
          await page.waitForTimeout(600);
          assert.equal((await lire()).largeur, 0, 'MapLibre devrait replier le crédit à la 1re interaction');
          await page.click('.maplibregl-ctrl-attrib-button');
          assert.ok((await lire()).largeur > 0, 'Le bouton « i » doit rouvrir le crédit');
        } finally {
          await contexte.close();
        }
      });
  }
});
