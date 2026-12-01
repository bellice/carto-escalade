// accessibilite.test.js — parcours réels dans un navigateur : focus clavier, mouvement réduit, données piégées.
// Un fichier par thème : node les lance en parallèle (voir tests/LISEZMOI.md).
// Nécessite une connexion : le style du fond de carte vient d'OpenFreeMap.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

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

describe('Accessibilité et sécurité', () => {
  test('le focus entre dans la fiche puis revient au déclencheur', { timeout: 90000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);

      // Parcours clavier réel : la recherche est le chemin praticable, les
      // falaises étant peintes dans une couche native non focalisable.
      await page.fill('input[type="search"]', 'Les Roches');
      await page.waitForTimeout(400);
      await page.focus('.btn-centrer');
      const avant = await page.evaluate(() => document.activeElement?.className);

      await page.keyboard.press('Enter');
      await page.waitForSelector('.popup', { timeout: 10000 });
      await page.waitForTimeout(800);

      const pendant = await page.evaluate(() =>
        document.getElementById('panneau-falaise')?.contains(document.activeElement));
      assert.equal(pendant, true, 'Le focus doit entrer dans la fiche à l\'ouverture');

      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
      const apres = await page.evaluate(() => document.activeElement?.className);
      assert.equal(apres, avant, 'Le focus doit revenir à l\'élément déclencheur');
    } finally {
      await contexte.close();
    }
  });

  test('le mouvement réduit est respecté (caméra et transitions)', { timeout: 90000 }, async () => {
    const contexte = await navigateur.newContext({
      viewport: { width: 1280, height: 900 },
      reducedMotion: 'reduce',
    });
    const page = await contexte.newPage();
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);

      const resultat = await page.evaluate(async () => {
        const { dureeAnimation } = await import('/assets/js/carte-utils.js');
        const sonde = document.querySelector('#panneau-falaise');
        return {
          duree: dureeAnimation(800),
          transition: getComputedStyle(sonde).transitionDuration,
        };
      });

      assert.equal(resultat.duree, 0,
        'Les vols de caméra doivent être instantanés quand le mouvement réduit est demandé');
      // Comparaison NUMÉRIQUE : le navigateur peut renvoyer la durée en
      // notation scientifique ("1e-05s"), qu'un test sur la chaîne raterait.
      const secondes = Number.parseFloat(resultat.transition);
      assert.ok(Number.isFinite(secondes) && secondes < 0.05,
        `Les transitions doivent être neutralisées (obtenu : ${resultat.transition})`);
    } finally {
      await contexte.close();
    }
  });

  test('des données piégées n\'injectent ni attribut ni URL exécutable', { timeout: 90000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur, { serviceWorkers: 'block' });
    try {
      await page.route('**/data.geojson', async (route) => {
        const reponse = await route.fetch();
        const geo = JSON.parse(await reponse.text());
        const cible = geo.features.find((f) => f.properties.nom === 'Les Roches');
        cible.properties.nom = 'Piege" onmouseover="window.__injecte=1" data-x="';
        cible.properties.lien_oblyk = 'javascript:window.__injecte2=1';
        await route.fulfill({
          response: reponse,
          body: JSON.stringify(geo),
          headers: { ...reponse.headers(), 'content-type': 'application/json' },
        });
      });
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);
      await ouvrirFalaise(page, REPERES.lesRoches);
      await page.hover('.popup h3').catch(() => {});
      await page.waitForTimeout(300);

      const resultat = await page.evaluate(() => ({
        injecte: Boolean(window.__injecte || window.__injecte2),
        titre: document.querySelector('.popup h3')?.textContent,
        schemas: Array.from(document.querySelectorAll('.popup a'))
          .map((a) => a.getAttribute('href'))
          .filter((h) => h && h.toLowerCase().startsWith('javascript:')),
      }));

      assert.equal(resultat.injecte, false, 'Du code injecté par les données a été exécuté');
      assert.match(resultat.titre, /^Piege" onmouseover=/,
        'Le nom piégé doit s\'afficher comme du texte littéral');
      assert.deepEqual(resultat.schemas, [], 'Une URL javascript: a survécu à urlSure');
    } finally {
      await contexte.close();
    }
  });
});
