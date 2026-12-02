// service-worker.test.js — parcours du service worker : première visite,
// installation, mises à jour. Un fichier par thème (voir tests/LISEZMOI.md).
// Nécessite une connexion : le style du fond de carte vient d'OpenFreeMap.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';

import { demarrerServeur } from '../serveur.js';
import {
  CHEMIN_SORTIE, exposerCarte, attendreCarte, attendreControle, nouveauContexte,
} from '../aide-carte.js';

const MOTEURS = { chromium, firefox, webkit };
const SW_DEPOT = fileURLToPath(new URL('../../sw.js', import.meta.url));
const UTILS_DEPOT = fileURLToPath(new URL('../../assets/js/utils.js', import.meta.url));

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
        // La prise de contrôle du premier worker n'est pas une mise à jour.
        await page.waitForTimeout(1500);
        assert.equal(await page.evaluate(() => Boolean(document.querySelector('.bandeau-maj'))), false,
          'Aucun bandeau de mise à jour sur une première visite');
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

describe('Mise à jour', () => {
  // Visite initiale d'une page contrôlée par le worker : attend que le worker
  // contrôle la page et que son installation (routes comprises) soit finie.
  async function premiereVisite(page, serveur) {
    await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.maplibregl-canvas', { timeout: 45000 });
    await page.evaluate(() => navigator.serviceWorker.ready);
    await attendreControle(page);
    await page.waitForTimeout(1500);
  }
  const bandeau = (page) => page.evaluate(() => {
    const b = document.querySelector('.bandeau-maj');
    return b && {
      role: b.getAttribute('role'),
      nom: b.getAttribute('aria-label'),
      texte: b.querySelector('[role="status"]')?.textContent,
      bouton: b.querySelector('button')?.textContent,
    };
  });

  // Déploiement ordinaire : sw.js est identique, un fichier du site change. Le
  // stale-while-revalidate sert l'ancienne version au premier rechargement ;
  // le worker le voit en revalidant (ETag) et prévient la page. updatefound ne
  // se déclenche pas dans ce cas.
  for (const nom of Object.keys(MOTEURS)) {
    test(`${nom} : un fichier du site modifié fait apparaître le bandeau, Recharger recharge`,
      { timeout: 150000 }, async (t) => {
        if (!navigateurs[nom]) return t.skip(`${nom} indisponible sur cette machine`);
        const surcharges = new Map();
        const serveur = await demarrerServeur({ surcharges });
        const { contexte, page } = await nouveauContexte(navigateurs[nom], { serviceWorkers: 'allow' });
        try {
          await premiereVisite(page, serveur);

          // Pas de bandeau à chaque chargement : un rechargement sans
          // déploiement n'en montre pas.
          await page.reload({ waitUntil: 'domcontentloaded' });
          await page.waitForSelector('.maplibregl-canvas', { timeout: 45000 });
          await page.waitForTimeout(2500);
          assert.equal(await bandeau(page), null, 'Aucun bandeau sans nouvelle version');

          // « Déploiement » : utils.js change sur le serveur, sw.js reste identique.
          surcharges.set('/assets/js/utils.js', `${await readFile(UTILS_DEPOT, 'utf8')}\n// version 2\n`);
          // Chromium et Firefox : le premier rechargement suffit. Le WebKit de
          // Playwright fait passer un rechargement sur deux hors du worker
          // (ses sous-ressources viennent alors du réseau ou de son cache
          // mémoire, sans revalidation) : on recharge jusqu'à ce qu'un
          // chargement passe par le worker, au plus quatre fois.
          let vu = false;
          for (let essai = 0; essai < 4 && !vu; essai++) {
            await page.reload({ waitUntil: 'domcontentloaded' });
            vu = await page.waitForSelector('.bandeau-maj', { timeout: 8000 }).then(() => true, () => false);
          }
          assert.ok(vu, 'Le bandeau doit apparaître après un déploiement');
          // Le texte arrive après l'insertion de la zone (annonce lecteur d'écran).
          await page.waitForFunction(
            () => document.querySelector('.bandeau-maj [role="status"]')?.textContent, { timeout: 5000 });

          assert.deepEqual(await bandeau(page), {
            role: 'region', nom: 'Mise à jour du site',
            texte: 'Nouvelle version disponible.', bouton: 'Recharger',
          });

          // Recharger recharge vraiment la page : le marqueur posé avant le
          // clic disparaît, et le bandeau ne revient pas (le cache est à jour).
          await page.evaluate(() => { window.__avantRecharge = true; });
          await Promise.all([page.waitForEvent('load'), page.click('.bandeau-maj button')]);
          assert.equal(await page.evaluate(() => window.__avantRecharge), undefined,
            'Le clic sur Recharger doit recharger la page');
          await page.waitForSelector('.maplibregl-canvas', { timeout: 45000 });
          await page.waitForTimeout(2500);
          assert.equal(await bandeau(page), null, 'Après rechargement, plus de bandeau : le cache est à jour');
        } finally {
          await contexte.close();
          await serveur.arreter();
        }
      });
  }

  // GitHub Pages fabrique l'ETag avec la date de dépôt du fichier : chaque
  // déploiement change l'ETag de TOUS les fichiers, modifiés ou non. Le bandeau
  // revenait alors à chaque fichier touché pour la première fois depuis le
  // déploiement (fiche, détail des voies), plusieurs fois de suite. Seul un
  // contenu réellement différent doit le faire apparaître.
  for (const nom of Object.keys(MOTEURS)) {
    test(`${nom} : un redéploiement au contenu identique ne fait pas apparaître le bandeau`,
      { timeout: 150000 }, async (t) => {
        if (!navigateurs[nom]) return t.skip(`${nom} indisponible sur cette machine`);
        const surcharges = new Map();
        const serveur = await demarrerServeur({ surcharges, etagsParDeploiement: true });
        const { contexte, page } = await nouveauContexte(navigateurs[nom], { serviceWorkers: 'allow' });
        try {
          await premiereVisite(page, serveur);

          // Redéploiement : tous les ETag changent, aucun contenu. La page
          // demande des fichiers du site : le worker les revalide.
          serveur.redeployer();
          await page.evaluate(() => Promise.all(
            ['assets/js/utils.js', 'assets/js/popups.js', 'assets/css/fiche.css', 'lieux/vallee-drome-diois/data.geojson']
              .map((u) => fetch(`${location.origin}/${u}`).then((r) => r.text()))));
          await page.waitForTimeout(2500);
          assert.equal(await bandeau(page), null, 'Aucun bandeau quand seuls les ETag ont changé');

          // Un contenu réellement différent le fait apparaître.
          surcharges.set('/assets/js/utils.js', `${await readFile(UTILS_DEPOT, 'utf8')}
// version 2
`);
          await page.evaluate(() => fetch(`${location.origin}/assets/js/utils.js`).then((r) => r.text()));
          await page.waitForSelector('.bandeau-maj', { timeout: 8000 });
        } finally {
          await contexte.close();
          await serveur.arreter();
        }
      });
  }

  // sw.js lui-même change : updatefound, puis controllerchange quand le nouveau
  // worker (skipWaiting + claim) prend la main.
  test('un nouveau sw.js fait apparaître le bandeau (updatefound, controllerchange)',
    { timeout: 150000 }, async () => {
      const surcharges = new Map();
      const serveur = await demarrerServeur({ surcharges });
      const { contexte, page } = await nouveauContexte(navigateurs.chromium, { serviceWorkers: 'allow' });
      try {
        await premiereVisite(page, serveur);
        assert.equal(await bandeau(page), null);

        surcharges.set('/sw.js', `${await readFile(SW_DEPOT, 'utf8')}\n// version 2\n`);
        // registration.update() part à chaque chargement (sw-client.js).
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForSelector('.bandeau-maj', { timeout: 30000 });
        assert.equal((await bandeau(page)).bouton, 'Recharger');
      } finally {
        await contexte.close();
        await serveur.arreter();
      }
    });
});
