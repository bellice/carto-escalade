// service-worker.test.js — parcours du service worker : première visite,
// installation, mises à jour. Un fichier par thème (voir tests/LISEZMOI.md).
// Nécessite une connexion : le style du fond de carte vient d'OpenFreeMap.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';

import { demarrerServeur } from '../serveur.js';
import { CHEMIN_SORTIE, exposerCarte, attendreCarte, nouveauContexte } from '../aide-carte.js';

const MOTEURS = { chromium, firefox, webkit };
const SW_DEPOT = fileURLToPath(new URL('../../sw.js', import.meta.url));

// Un moteur absent de la machine (navigateur non installé) fait sauter ses
// tests au lieu de rougir toute la suite.
const navigateurs = {};

before(async () => {
  for (const [nom, moteur] of Object.entries(MOTEURS)) {
    try {
      navigateurs[nom] = await moteur.launch(nom === 'chromium' ? { args: ['--no-sandbox'] } : {});
    } catch {
      navigateurs[nom] = null;
    }
  }
});

after(async () => {
  for (const navigateur of Object.values(navigateurs)) await navigateur?.close();
});

describe('Première visite', () => {
  // Profil vierge, service worker autorisé, aucun rechargement : la carte doit
  // s'afficher d'elle-même pendant que le worker s'installe. Le blocage rapporté
  // n'a pas été reproduit (docs/hors-ligne.md) : ce parcours verrouille le
  // comportement attendu sur les trois moteurs.
  for (const nom of Object.keys(MOTEURS)) {
    test(`${nom} : la carte se charge sans rechargement`, { timeout: 120000 }, async (t) => {
      if (!navigateurs[nom]) return t.skip(`${nom} indisponible sur cette machine`);
      const serveur = await demarrerServeur();
      const { contexte, page } = await nouveauContexte(navigateurs[nom], { serviceWorkers: 'allow' });
      try {
        await exposerCarte(page);
        await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
        // La couche des falaises n'existe qu'une fois données ET style chargés.
        await attendreCarte(page, 45000);
        await page.waitForFunction(() => window.__carteTest.loaded(), { timeout: 45000 });

        assert.equal(
          await page.evaluate(() => Boolean(document.getElementById('etat-chargement'))), false,
          'Le message de chargement doit avoir disparu sans rechargement',
        );
        // Le worker finit par prendre la main sans que la page ait été rechargée.
        await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), { timeout: 45000 });
      } finally {
        await contexte.close();
        await serveur.arreter();
      }
    });
  }
});

describe('Installation tolérante', () => {
  // Avant : cache.addAll échouait en bloc, un seul fichier absent du déploiement
  // annulait toute l'installation, sans message.
  test('une entrée du pré-cache absente du serveur n\'annule pas l\'installation',
    { timeout: 120000 }, async () => {
      const source = await readFile(SW_DEPOT, 'utf8');
      const marque = "'./index.html',";
      assert.ok(source.includes(marque), 'sw.js a changé : adapter ce test');
      const surcharges = new Map([
        ['/sw.js', source.replace(marque, `${marque} './assets/js/fichier-absent.js',`)],
      ]);
      const serveur = await demarrerServeur({ surcharges });
      const { contexte, page } = await nouveauContexte(navigateurs.chromium, { serviceWorkers: 'allow' });
      try {
        await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('.maplibregl-canvas', { timeout: 30000 });
        await page.evaluate(() => navigator.serviceWorker.ready);

        const cache = await page.evaluate(async () => {
          const nom = (await caches.keys()).find((k) => k.startsWith('sorties-escalade-v'));
          const urls = nom ? (await (await caches.open(nom)).keys()).map((r) => new URL(r.url).pathname) : [];
          return { nom, urls };
        });
        assert.ok(cache.nom, 'Le worker doit s\'être installé : aucun cache de coquille trouvé');
        assert.ok(cache.urls.includes('/assets/js/carte.js'),
          'Les fichiers présents doivent être mis en cache malgré l\'entrée absente');
        assert.ok(!cache.urls.includes('/assets/js/fichier-absent.js'));
      } finally {
        await contexte.close();
        await serveur.arreter();
      }
    });
});
