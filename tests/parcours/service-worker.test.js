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

// Pré-cache par lieu : l'accueil ne met en cache que sa coquille, un lieu est
// mis en cache en entier à sa première visite et reste utilisable hors ligne.
describe('Pré-cache par lieu', () => {
  const LIEU_A = 'cassis-ciotat';
  const LIEU_B = 'dentelles-montmirail';
  const LIEU_JAMAIS_VISITE = 'vallee-drome-diois';

  const urlsEnCache = (page) => page.evaluate(async () => {
    const nom = (await caches.keys()).find((k) => k.startsWith('sorties-escalade-v'));
    if (!nom) return [];
    return (await (await caches.open(nom)).keys()).map((r) => new URL(r.url).pathname + new URL(r.url).search);
  });

  async function ouvrirAccueil(page, serveur) {
    await page.goto(serveur.base + '/index.html', { waitUntil: 'load' });
    await page.evaluate(() => navigator.serviceWorker.ready);
    await attendreControle(page);
  }

  // Un lieu est complet quand tout ce que la page a chargé depuis le site, plus
  // le détail de ses voies (que la page ne demande qu'à l'ouverture d'une
  // fiche), se trouve dans le cache. Attente par relevé répété, sans durée fixe.
  async function attendreLieuComplet(page, lieu, delai = 60000) {
    const fin = Date.now() + delai;
    let manquants = [];
    while (Date.now() < fin) {
      manquants = await page.evaluate(async (l) => {
        const geo = await (await fetch(`/lieux/${l}/data.geojson`)).json();
        const routes = geo.features
          .filter((f) => f.properties.categorie === 'falaise' && f.properties.routes)
          .map((f) => `${location.origin}/lieux/${l}/routes/${f.properties.routes}.json`);
        const vues = performance.getEntriesByType('resource').map((r) => r.name).filter((n) => n.startsWith(location.origin));
        const absents = [];
        // index.html : la page est mise en cache sous ce nom, le repli de la navigation y renvoie les URL de répertoire.
        for (const u of new Set([...vues, ...routes, new URL('index.html', location.href).href])) {
          if (!(await caches.match(u))) absents.push(new URL(u).pathname + new URL(u).search);
        }
        return absents;
      }, lieu);
      if (!manquants.length) return;
      await page.waitForTimeout(500);
    }
    assert.fail(`${lieu} : fichiers toujours absents du cache après ${delai} ms : ${manquants.join(', ')}`);
  }

  // Page ouverte hors ligne : carte, légende, modules (hors-ligne.js monte son
  // bouton), et chaque fichier du détail des voies lisible.
  async function verifierLieuHorsLigne(page, contexte, serveur, lieu) {
    const echecs = [];
    const suivre = (r) => { if (r.url().startsWith(serveur.base)) echecs.push(r.url()); };
    page.on('requestfailed', suivre);
    await contexte.setOffline(true);
    try {
      await page.goto(`${serveur.base}/lieux/${lieu}/`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.maplibregl-canvas', { timeout: 30000 });
      await page.waitForSelector('.btn-preparer', { timeout: 15000 });
      await page.waitForTimeout(1500);
      const etat = await page.evaluate(async (l) => {
        const geo = await (await fetch(`/lieux/${l}/data.geojson`)).json();
        const routes = [...new Set(geo.features
          .filter((f) => f.properties.categorie === 'falaise' && f.properties.routes)
          .map((f) => `/lieux/${l}/routes/${f.properties.routes}.json`))];
        const statuts = await Promise.all(routes.map((u) => fetch(u).then((r) => r.status, () => 0)));
        return {
          legende: Boolean(document.querySelector('.legende-contenu')),
          erreurDonnees: Boolean(document.querySelector('.etat-chargement.erreur')),
          routes: routes.length,
          routesIllisibles: routes.filter((_, i) => statuts[i] !== 200),
          module: await import('/assets/js/bouton-gps.js').then(() => true, () => false),
        };
      }, lieu);
      assert.equal(etat.erreurDonnees, false, `${lieu} : erreur de chargement des données hors ligne`);
      assert.equal(etat.legende, true, `${lieu} : légende absente hors ligne`);
      assert.ok(etat.routes > 0, `${lieu} : aucun détail de voies à vérifier`);
      assert.deepEqual(etat.routesIllisibles, [], `${lieu} : détails de voies illisibles hors ligne`);
      assert.equal(etat.module, true, `${lieu} : import dynamique en échec hors ligne`);
      assert.deepEqual(echecs, [], `${lieu} : requêtes locales en échec hors ligne`);
    } finally {
      page.off('requestfailed', suivre);
    }
  }

  test('visiter seulement l\'accueil ne met en cache que sa coquille', { timeout: 120000 }, async () => {
    const serveur = await demarrerServeur();
    const { contexte, page } = await nouveauContexte(navigateurs.chromium, { serviceWorkers: 'allow' });
    try {
      await ouvrirAccueil(page, serveur);
      await page.waitForTimeout(2500);
      const urls = await urlsEnCache(page);
      assert.deepEqual(urls.filter((u) => u.startsWith('/lieux/') || u.includes('maplibre') || u.includes('/assets/js/carte.js')), [],
        `L'accueil ne doit pas télécharger les pages carte : ${urls.join(', ')}`);
      assert.ok(urls.includes('/index.html') && urls.includes('/assets/js/demarrer-accueil.js'),
        'La coquille de l\'accueil doit être en cache');
      assert.ok(urls.length <= 10, `Coquille de l'accueil trop large : ${urls.length} fichiers`);

      // L'accueil lui-même s'ouvre hors ligne, scripts compris.
      const echecs = [];
      page.on('requestfailed', (r) => { if (r.url().startsWith(serveur.base)) echecs.push(r.url()); });
      await contexte.setOffline(true);
      await page.reload({ waitUntil: 'load' });
      assert.equal(await page.title(), 'Tokelau');
      assert.deepEqual(echecs, [], 'L\'accueil doit se recharger hors ligne sans requête locale en échec');
    } finally {
      await contexte.close();
      await serveur.arreter();
    }
  });

  test('un lieu visité depuis l\'accueil, puis un second, restent utilisables hors ligne',
    { timeout: 180000 }, async () => {
      const serveur = await demarrerServeur();
      const { contexte, page } = await nouveauContexte(navigateurs.chromium, { serviceWorkers: 'allow' });
      try {
        await ouvrirAccueil(page, serveur);
        for (const lieu of [LIEU_A, LIEU_B]) {
          await page.goto(`${serveur.base}/lieux/${lieu}/`, { waitUntil: 'domcontentloaded' });
          await page.waitForSelector('.maplibregl-canvas', { timeout: 45000 });
          await attendreLieuComplet(page, lieu);
        }
        const urls = await urlsEnCache(page);
        assert.deepEqual(urls.filter((u) => u.startsWith(`/lieux/${LIEU_JAMAIS_VISITE}/`)), [],
          'Un lieu jamais visité ne doit pas être téléchargé');

        for (const lieu of [LIEU_A, LIEU_B]) await verifierLieuHorsLigne(page, contexte, serveur, lieu);
      } finally {
        await contexte.close();
        await serveur.arreter();
      }
    });

  // Un nouveau worker crée un cache neuf et supprime l'ancien à l'activation :
  // il doit y reprendre les lieux déjà visités, sinon ils cesseraient de
  // fonctionner hors ligne jusqu'à la prochaine visite en ligne.
  test('une nouvelle version du worker conserve les lieux visités hors ligne',
    { timeout: 180000 }, async () => {
      const source = await readFile(SW_DEPOT, 'utf8');
      const marque = /const CACHE_NAME = `\$\{CACHE_PREFIXE\}(\d+)`;/.exec(source);
      assert.ok(marque, 'sw.js a changé : adapter ce test');
      const suivante = Number(marque[1]) + 1;
      const surcharges = new Map();
      const serveur = await demarrerServeur({ surcharges });
      const { contexte, page } = await nouveauContexte(navigateurs.chromium, { serviceWorkers: 'allow' });
      try {
        await ouvrirAccueil(page, serveur);
        await page.goto(`${serveur.base}/lieux/${LIEU_A}/`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('.maplibregl-canvas', { timeout: 45000 });
        await attendreLieuComplet(page, LIEU_A);
        // La mise à jour arrive depuis l'accueil : aucune page du lieu n'est
        // ouverte, seul le contenu de l'ancien cache dit qu'il a été visité.
        await page.goto(`${serveur.base}/index.html`, { waitUntil: 'load' });

        surcharges.set('/sw.js', source.replace(marque[0], marque[0].replace(marque[1], String(suivante))));
        await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));
        // L'ancien cache disparaît à l'activation du nouveau worker.
        const fin = Date.now() + 60000;
        let noms = [];
        while (Date.now() < fin) {
          noms = (await page.evaluate(() => caches.keys())).filter((k) => k.startsWith('sorties-escalade-v'));
          if (noms.length === 1 && noms[0].endsWith(String(suivante))) break;
          await page.waitForTimeout(300);
        }
        assert.deepEqual(noms, [`sorties-escalade-v${suivante}`], 'Le nouveau worker doit remplacer l\'ancien cache');

        const urls = await urlsEnCache(page);
        assert.ok(urls.includes(`/lieux/${LIEU_A}/data.geojson`) && urls.includes('/assets/js/carte.js'),
          'Le lieu visité doit être repris dans le cache neuf');
        assert.deepEqual(urls.filter((u) => u.startsWith(`/lieux/${LIEU_B}/`)), [],
          'Un lieu jamais visité ne doit pas apparaître avec la mise à jour');
        await verifierLieuHorsLigne(page, contexte, serveur, LIEU_A);
      } finally {
        await contexte.close();
        await serveur.arreter();
      }
    });
});
