// hors-ligne.test.js — parcours réels dans un navigateur : résilience réseau : échec de chargement, hors ligne, pré-téléchargement.
// Un fichier par thème : node les lance en parallèle (voir tests/LISEZMOI.md).
// Nécessite une connexion : le style du fond de carte vient d'OpenFreeMap.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

import { demarrerServeur } from '../serveur.js';
import {
  REPERES, CHEMIN_SORTIE, exposerCarte, attendreCarte, attendreControle, ouvrirFalaise, nouveauContexte,
} from '../aide-carte.js';

// Modèle de fond de carte tel que hors-ligne.js l'enregistre : le segment de
// build pour une URL /planet/<build>/, le gabarit entier sinon (ex. la forme
// /backup_planet/<build>/{z}/{x}/{y}.pbf, servie un temps). Un faux modèle
// ferait basculer le bouton sur « Repréparer ».
async function modeleDeBuild(page) {
  return page.evaluate(() => {
    const url = window.__carteTest.getSource('openmaptiles').tiles[0];
    const m = /\/planet\/([^/]+)\//.exec(url);
    return m ? m[1] : url;
  });
}

// Gabarit d'URL des tuiles que la carte utilise vraiment, avec {z}/{x}/{y}.
// Le modèle enregistré n'en est qu'un segment de build pour /planet/<build>/ :
// c'est ce gabarit qui fabrique les URLs des tuiles.
async function gabaritDeCarte(page) {
  return page.evaluate(() => window.__carteTest.getSource('openmaptiles').tiles[0]);
}

// Points (falaises, parkings, gîte) d'un lieu, lus dans son data.geojson.
async function pointsDuLieu(lieu) {
  const { readFile } = await import('node:fs/promises');
  const geo = JSON.parse(await readFile(new URL(`../../lieux/${lieu}/data.geojson`, import.meta.url), 'utf8'));
  return geo.features.map((f) => f.geometry.coordinates);
}

// URLs des tuiles que « Préparer » télécharge pour ce lieu, sur le gabarit donné.
// Même calcul que hors-ligne.js (tuilesPourPoints), pour que le test fabrique
// exactement ce que la page attend.
async function urlsDuLieu(gabarit, lieu) {
  const { tuilesPourPoints } = await import('../../assets/js/hors-ligne.js');
  return Array.from(tuilesPourPoints(await pointsDuLieu(lieu)), (t) => {
    const [z, x, y] = t.split('/');
    return gabarit.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  });
}

// Remplit le cache des tuiles du service worker avec de fausses tuiles à ces
// URLs, sans rien télécharger. Vide d'abord le cache.
async function remplirCacheTuiles(page, urls) {
  await page.evaluate(async (liste) => {
    await caches.delete('sorties-escalade-tuiles-v1');
    const cache = await caches.open('sorties-escalade-tuiles-v1');
    for (const url of liste) await cache.put(url, new Response('x'));
  }, urls);
}

const LIEU_REFERENCE = CHEMIN_SORTIE.split('/')[2];

// Même forme de modèle, autre build : ses tuiles ne sont plus servies.
const autreBuild = (modele) => modele.replace(/\d{8}_\d{6}_\w+/, '19990101_000000_pt');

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

describe('Résilience réseau', () => {
  // LE bug de référence : la promesse rejetée restait en cache, donc réessayer
  // échouait même une fois le réseau revenu. Service worker désactivé, sinon
  // il sert les données depuis son cache et le chemin d'échec n'est jamais
  // emprunté.
  test('un échec de chargement est signalé, puis rattrapable', { timeout: 90000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur, { serviceWorkers: 'block' });
    try {
      let couper = true;
      await page.route('**/routes/*.json', (route) => (couper ? route.abort('failed') : route.continue()));
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);
      await ouvrirFalaise(page, REPERES.lesRoches);

      const enPanne = await page.evaluate(() => ({
        message: Boolean(document.querySelector('.detail-indisponible')),
        bouton: Boolean(document.querySelector('.btn-reessayer-voies')),
        histo: Boolean(document.querySelector('.voies-histo')),
      }));
      assert.equal(enPanne.message, true,
        'Un échec doit être annoncé, pas faire disparaître silencieusement le bloc');
      assert.equal(enPanne.bouton, true, 'Un bouton Réessayer doit être proposé');
      assert.equal(enPanne.histo, false);

      couper = false;
      await page.click('.btn-reessayer-voies');
      await page.waitForSelector('.voies-histo', { timeout: 10000 });

      const retabli = await page.evaluate(() => ({
        cases: document.querySelectorAll('.histo-case').length,
        message: Boolean(document.querySelector('.detail-indisponible')),
      }));
      assert.ok(retabli.cases > 0,
        'Réessayer doit repartir sur le réseau : si la promesse rejetée reste ' +
        'en cache, ce clic ne peut jamais aboutir.');
      assert.equal(retabli.message, false);
    } finally {
      await contexte.close();
    }
  });

  test('le bandeau hors-ligne suit l\'état du réseau', { timeout: 90000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);

      const lire = () => page.evaluate(() => document.querySelector('.bandeau-hors-ligne')?.hidden);
      assert.equal(await lire(), true, 'Bandeau masqué tant qu\'on est en ligne');

      await contexte.setOffline(true);
      await page.waitForTimeout(500);
      assert.equal(await lire(), false, 'Bandeau affiché hors ligne');

      await contexte.setOffline(false);
      await page.waitForTimeout(500);
      assert.equal(await lire(), true, 'Bandeau masqué au retour du réseau');
    } finally {
      await contexte.close();
    }
  });

  // L'indicateur était une barre pleine largeur ancrée en bas, en z-index 30 :
  // il masquait ENTIÈREMENT l'attribution OpenStreetMap (obligation de
  // crédit), mangeait 7px de la légende dépliée et 27px de la fiche mobile.
  // La règle qui en sort : recouvrir le canevas de carte est gratuit,
  // recouvrir de l'interface ne l'est pas.
  test('l\'indicateur hors-ligne ne recouvre aucun élément d\'interface',
    { timeout: 150000 }, async () => {
      const chevauche = (a, b) => Boolean(a && b)
        && !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);

      for (const vue of [
        { largeur: 390, hauteur: 844, tactile: true, nom: 'mobile' },
        { largeur: 1280, hauteur: 900, tactile: false, nom: 'bureau' },
      ]) {
        const { contexte, page } = await nouveauContexte(navigateur, {
          viewport: { width: vue.largeur, height: vue.hauteur },
        });
        try {
          await exposerCarte(page);
          await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
          await attendreCarte(page);
          await contexte.setOffline(true);
          await page.waitForTimeout(600);

          const releve = () => page.evaluate(() => {
            const g = (s) => {
              const e = document.querySelector(s);
              if (!e || e.hidden || getComputedStyle(e).display === 'none') return null;
              const b = e.getBoundingClientRect();
              return b.width && b.height
                ? { left: b.left, right: b.right, top: b.top, bottom: b.bottom } : null;
            };
            return {
              puce: g('.bandeau-hors-ligne'),
              attribution: g('.maplibregl-ctrl-bottom-right'),
              legende: g('.legende'),
              fiche: g('.maplibregl-popup'),
              recherche: g('.recherche'),
              zoom: g('.maplibregl-ctrl-top-right'),
            };
          });

          const controler = async (etat) => {
            const r = await releve();
            assert.ok(r.puce, `${vue.nom} / ${etat} : l'indicateur doit être visible hors ligne`);
            assert.ok(r.attribution,
              `${vue.nom} / ${etat} : l'attribution OpenStreetMap doit rester visible`);
            for (const cible of ['attribution', 'legende', 'fiche', 'recherche', 'zoom']) {
              assert.equal(chevauche(r.puce, r[cible]), false,
                `${vue.nom} / ${etat} : l'indicateur recouvre ${cible}`);
            }
          };

          await controler('au repos');
          // Légende dépliée puis fiche ouverte : les deux états qui remplissent
          // le bas de l'écran, donc ceux où l'ancien bandeau gênait.
          await ouvrirFalaise(page, REPERES.lesRoches);
          await controler('fiche ouverte');
        } finally {
          await contexte.close();
        }
      }
    });

  // Le pire défaut trouvé sur cette fonctionnalité : hors ligne, un clic sur
  // « Préparer » enregistrait « prête, 463 tuiles » en UNE seconde alors que
  // 465 fichiers sur 469 avaient échoué. Une confiance fausse ne se découvre
  // qu'au pied de la falaise, sans réseau pour rattraper.
  test('hors ligne, préparer est refusé et n\'enregistre aucune fausse réussite',
    { timeout: 120000 }, async () => {
      const { contexte, page } = await nouveauContexte(navigateur);
      try {
        await exposerCarte(page);
        await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
        await attendreCarte(page);
        // Préparer exige que le service worker contrôle la page (voir plus bas) :
        // sans cette attente le clic forcé ci-dessous serait ignoré, et le test
        // dépendrait de la vitesse d'installation du worker.
        await attendreControle(page);
        await page.evaluate(() => localStorage.removeItem('preparation-hors-ligne'));

        await contexte.setOffline(true);
        await page.waitForTimeout(600);

        const bouton = () => page.evaluate(() => {
          const b = document.querySelector('.btn-preparer');
          return { libelle: b.textContent, desactive: b.disabled, title: b.title };
        });
        const avant = await bouton();
        assert.equal(avant.desactive, true,
          'Hors ligne, préparer ne peut rien produire : le bouton doit être désactivé');
        assert.match(avant.title, /réseau/i, 'La raison doit être dite, pas seulement le grisé');

        // Clic forcé : désactiver ne suffit pas, le réseau peut aussi tomber
        // PENDANT une préparation. C'est le garde-fou sur le résultat qui doit
        // tenir, seul.
        await page.evaluate(() => {
          const b = document.querySelector('.btn-preparer');
          b.disabled = false;
          b.click();
        });
        await page.waitForFunction(
          () => !/%|Annuler/.test(document.querySelector('.btn-preparer').textContent),
          { timeout: 60000 }
        );

        const apres = await bouton();
        assert.equal(apres.libelle, 'Échec',
          'Un lot entièrement en échec ne doit jamais s\'afficher comme une réussite');
        assert.equal(
          await page.evaluate(() => localStorage.getItem('preparation-hors-ligne')), null,
          'Aucun état ne doit être écrit : un état correct antérieur doit survivre'
        );
        assert.match(apres.title, /sans réseau/i, 'La cause doit être nommée');
      } finally {
        await contexte.close();
      }
    });

  // Régression réelle : un module ajouté sans être pré-caché faisait échouer
  // l'import et donc TOUTE la carte, au premier chargement hors ligne.
  test('la page se recharge entièrement hors ligne', { timeout: 120000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur);
    try {
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.maplibregl-canvas', { timeout: 30000 });
      // Laisse le service worker terminer son pré-cache (install + routes).
      await page.evaluate(() => navigator.serviceWorker.ready);
      await page.waitForTimeout(3000);

      await contexte.setOffline(true);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.maplibregl-canvas', { timeout: 30000 });
      await page.waitForTimeout(2000);

      const horsLigne = await page.evaluate(() => ({
        marqueursOuLegende: Boolean(document.querySelector('.legende-contenu')),
        erreurDonnees: Boolean(document.querySelector('.etat-chargement.erreur')),
        boutonPreparer: Boolean(document.querySelector('.btn-preparer')),
      }));
      assert.equal(horsLigne.erreurDonnees, false,
        'Les données doivent venir du pré-cache, sans erreur');
      assert.equal(horsLigne.marqueursOuLegende, true);
      assert.equal(horsLigne.boutonPreparer, true,
        'hors-ligne.js doit être pré-caché, sinon son import fait tomber toute la carte');
    } finally {
      await contexte.close();
    }
  });

  // Les liens du site pointent vers des RÉPERTOIRES (/sorties/x/) alors que
  // PRECACHE contient des fichiers (/sorties/x/index.html) : sans le repli
  // vers index.html dans le handler de navigation, la clé de cache ne
  // correspond pas et la page est introuvable hors ligne — alors qu'elle est
  // bel et bien en cache.
  test('l\'URL courte d\'une sortie se charge hors ligne', { timeout: 120000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur);
    const REPERTOIRE_SORTIE = CHEMIN_SORTIE.replace(/index\.html$/, '');
    try {
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.maplibregl-canvas', { timeout: 30000 });
      await page.evaluate(() => navigator.serviceWorker.ready);
      await page.waitForTimeout(3000);

      await contexte.setOffline(true);
      await page.goto(serveur.base + REPERTOIRE_SORTIE, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.maplibregl-canvas', { timeout: 30000 });
      await page.waitForTimeout(2000);

      assert.equal(
        await page.evaluate(() => Boolean(document.querySelector('.legende-contenu'))), true,
        'La page doit se charger depuis le cache même demandée par son URL de répertoire'
      );
      assert.equal(
        await page.evaluate(() => Boolean(document.querySelector('.etat-chargement.erreur'))), false,
        'Aucune erreur de données attendue : tout vient du pré-cache'
      );
    } finally {
      await contexte.close();
    }
  });

  // Télécharger 21 Mo ne sert à rien si le navigateur les évince avant la
  // sortie (stockage « best-effort » par défaut ; WebKit purge en plus après
  // 7 jours sans visite). Deux exigences se testent ici :
  //  - persist() ne doit PAS partir au chargement, sinon on réclame une
  //    permission avant que l'utilisateur ait exprimé quoi que ce soit ;
  //  - quand la durabilité n'est pas acquise, « Prête » doit le dire.
  test('la préparation réclame un stockage durable, et le dit si elle ne l\'obtient pas',
    { timeout: 120000 }, async () => {
      for (const durable of [false, true]) {
        // serviceWorkers bloqués : au rechargement, le SW resservirait
        // carte.js depuis SON cache, hors de portée de page.route — la carte
        // ne serait alors jamais exposée aux tests. Le SW n'est pas le sujet
        // ici (il l'est dans le test précédent).
        const { contexte, page } = await nouveauContexte(navigateur, { serviceWorkers: 'block' });
        try {
          await page.addInitScript((valeur) => {
            window.__appelsStockage = [];
            const vrai = navigator.storage;
            Object.defineProperty(navigator, 'storage', {
              configurable: true,
              value: {
                persisted: async () => { window.__appelsStockage.push('persisted'); return valeur; },
                persist: async () => { window.__appelsStockage.push('persist'); return valeur; },
                estimate: () => vrai.estimate(),
              },
            });
          }, durable);
          await exposerCarte(page);
          await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
          await attendreCarte(page);

          // Simuler une carte déjà préparée SANS télécharger 21 Mo : il faut
          // le vrai segment de build, sinon le bouton bascule sur
          // « Repréparer » et on ne teste pas l'état visé.
          const modele = await modeleDeBuild(page);
          const gabarit = await gabaritDeCarte(page);
          await page.evaluate(([mod, gab]) => localStorage.setItem('preparation-hors-ligne',
            JSON.stringify({ date: new Date().toISOString(), modele: mod, gabarit: gab, nbTuiles: 463 })), [modele, gabarit]);
          // « Prête » exige les tuiles dans Cache Storage (voir le parcours
          // suivant) : on les simule, sans rien télécharger.
          await remplirCacheTuiles(page, await urlsDuLieu(gabarit, LIEU_REFERENCE));

          await page.reload({ waitUntil: 'domcontentloaded' });
          await attendreCarte(page);
          await page.waitForTimeout(800);

          const vu = await page.evaluate(() => {
            const b = document.querySelector('.btn-preparer');
            return { libelle: b.textContent, title: b.title, appels: window.__appelsStockage.slice() };
          });

          assert.equal(vu.libelle, 'Prête', `Libellé inattendu (durable=${durable})`);
          assert.ok(vu.appels.includes('persisted'),
            'persisted() doit être interrogé au montage, sinon la description ment aux visites suivantes');
          assert.ok(!vu.appels.includes('persist'),
            'persist() ne doit être demandé qu\'au clic, jamais au chargement');
          assert.equal(vu.title.includes('peut libérer cet espace'), !durable,
            `La réserve sur la durabilité doit apparaître si et seulement si elle n'est pas acquise (durable=${durable})`);
        } finally {
          await contexte.close();
        }
      }
    });
});

describe('Bouton Préparer : état réel', () => {
  // localStorage dit « préparée », mais le navigateur a pu vider le cache, ou
  // la préparation avoir été lancée avant que le service worker contrôle la
  // page, donc sans rien ranger. « Prête » doit s'appuyer sur Cache Storage.
  test('« Prête » exige au moins la moitié des tuiles du lieu dans Cache Storage',
    { timeout: 150000 }, async () => {
      // Service worker bloqué : c'est le contenu de Cache Storage, posé à la
      // main, qui est la variable du test.
      const { contexte, page } = await nouveauContexte(navigateur, { serviceWorkers: 'block' });
      try {
        await exposerCarte(page);
        await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
        await attendreCarte(page);
        const modele = await modeleDeBuild(page);
        const gabarit = await gabaritDeCarte(page);
        await page.evaluate(([mod, gab]) => localStorage.setItem('preparation-hors-ligne', JSON.stringify({
          date: new Date().toISOString(), modele: mod, gabarit: gab, nbTuiles: 100, nbTuilesVisees: 100,
        })), [modele, gabarit]);

        const libelleApres = async () => {
          await page.reload({ waitUntil: 'domcontentloaded' });
          await attendreCarte(page);
          await page.waitForSelector('.btn-preparer');
          await page.waitForTimeout(800);
          return page.evaluate(() => document.querySelector('.btn-preparer').textContent);
        };

        const attendues = await urlsDuLieu(gabarit, LIEU_REFERENCE);
        const moitie = Math.ceil(attendues.length / 2);

        await remplirCacheTuiles(page, []);
        assert.equal(await libelleApres(), 'Préparer', 'État écrit mais cache vide : jamais « Prête »');

        await remplirCacheTuiles(page, attendues.slice(0, moitie - 1));
        assert.equal(await libelleApres(), 'Préparer',
          `${moitie - 1} tuiles sur ${attendues.length} : sous le seuil de 50 %`);

        await remplirCacheTuiles(page, attendues.slice(0, moitie));
        assert.equal(await libelleApres(), 'Prête',
          `${moitie} tuiles sur ${attendues.length} : seuil atteint`);

        // Des tuiles d'un AUTRE modèle de fond ne comptent pas : elles ne
        // sont plus servies.
        await remplirCacheTuiles(page, await urlsDuLieu(autreBuild(gabarit), LIEU_REFERENCE));
        assert.equal(await libelleApres(), 'Préparer', 'Tuiles d\'un autre modèle : la préparation n\'existe pas');

        // Les tuiles d'un AUTRE LIEU ne comptent pas non plus : l'état est
        // unique pour le site, mais « Prête » doit dire si CE lieu est prêt.
        // Préparer la Drôme ne rend pas la page de Crozon prête.
        await remplirCacheTuiles(page, await urlsDuLieu(gabarit, 'presquile-crozon'));
        assert.equal(await libelleApres(), 'Préparer', 'Tuiles d\'un autre lieu : ce lieu n\'est pas préparé');
      } finally {
        await contexte.close();
      }
    });

  // Sans contrôle du service worker (premières secondes d'une première visite,
  // ou Ctrl+F5), préparer téléchargerait sans rien ranger. Le contrôle est
  // simulé : un service worker bloqué n'a pas de controller, et la prise de
  // contrôle réelle est trop lente et aléatoire pour un test déterministe.
  test('préparer est bloqué tant que le service worker ne contrôle pas la page',
    { timeout: 120000 }, async () => {
      const { contexte, page } = await nouveauContexte(navigateur, { serviceWorkers: 'block' });
      try {
        await page.addInitScript(() => {
          let controleur = null;
          Object.defineProperty(navigator.serviceWorker, 'controller', { configurable: true, get: () => controleur });
          window.__donnerControle = () => {
            controleur = {};
            navigator.serviceWorker.dispatchEvent(new Event('controllerchange'));
          };
        });
        await exposerCarte(page);
        await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
        await attendreCarte(page);
        await page.waitForSelector('.btn-preparer');

        const lire = () => page.evaluate(() => {
          const b = document.querySelector('.btn-preparer');
          return {
            libelle: b.textContent, desactive: b.disabled, title: b.title,
            etat: localStorage.getItem('preparation-hors-ligne'),
          };
        });

        const avant = await lire();
        assert.equal(avant.libelle, 'Préparer');
        assert.equal(avant.desactive, true, 'Sans contrôle du worker, le bouton doit être grisé');
        assert.match(avant.title, /installer/i, 'La raison doit être dite, pas seulement le grisé');

        // Clic forcé : le garde-fou de preparer() doit tenir seul.
        await page.evaluate(() => {
          const b = document.querySelector('.btn-preparer');
          b.disabled = false;
          b.click();
        });
        await page.waitForTimeout(800);
        const clic = await lire();
        assert.equal(clic.libelle, 'Préparer', 'Un clic sans contrôle ne doit rien lancer');
        assert.equal(clic.etat, null, 'Aucun état « préparée » ne doit être écrit');

        // Le worker prend la main : le bouton se dégrise.
        await page.evaluate(() => window.__donnerControle());
        await page.waitForFunction(() => !document.querySelector('.btn-preparer').disabled, { timeout: 5000 });
        const apres = await lire();
        assert.equal(apres.desactive, false);
        assert.doesNotMatch(apres.title, /Indisponible/);

        // Une préparation faite sous contrôle, tuiles en cache : « Prête ».
        const modele = await modeleDeBuild(page);
        const gabarit = await gabaritDeCarte(page);
        await page.evaluate(([mod, gab]) => localStorage.setItem('preparation-hors-ligne', JSON.stringify({
          date: new Date().toISOString(), modele: mod, gabarit: gab, nbTuiles: 20, nbTuilesVisees: 20,
        })), [modele, gabarit]);
        await remplirCacheTuiles(page, await urlsDuLieu(gabarit, LIEU_REFERENCE));
        await page.evaluate(() => window.__donnerControle());
        await page.waitForFunction(
          () => document.querySelector('.btn-preparer').textContent === 'Prête', { timeout: 5000 },
        );
      } finally {
        await contexte.close();
      }
    });
});

// Zone couverte par « Préparer » : un anneau d'une tuile autour de chaque point
// du lieu, aux zooms 7 à 14. Aucun `bounds` n'est défini sur la source
// OpenFreeMap (voir docs/hors-ligne.md, « Zone couverte ») : c'est la liste des
// tuiles, calculée par tuilesPourPoints, qui borne le téléchargement. Ce test
// lance une vraie préparation avec les tuiles simulées (aucun octet d'OpenFreeMap
// téléchargé) et vérifie les URLs demandées.
describe('Zone du pré-téléchargement', () => {
  const tuileDe = (lon, lat, z) => {
    const n = 2 ** z;
    const rad = (lat * Math.PI) / 180;
    return {
      x: Math.floor(((lon + 180) / 360) * n),
      y: Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n),
    };
  };

  for (const lieu of ['vallee-drome-diois', 'presquile-crozon', 'dentelles-montmirail', 'cassis-ciotat']) {
    test(`${lieu} : « Préparer » ne demande que des tuiles à une tuile d'un point du lieu`,
      { timeout: 120000 }, async () => {
        const { readFile } = await import('node:fs/promises');
        const geo = JSON.parse(await readFile(new URL(`../../lieux/${lieu}/data.geojson`, import.meta.url), 'utf8'));
        const points = geo.features.map((f) => f.geometry.coordinates);

        const { contexte, page } = await nouveauContexte(navigateur, { serviceWorkers: 'block' });
        try {
          // Le contrôle du service worker est simulé (un worker bloqué n'en a pas) :
          // préparer est refusé sans lui.
          await page.addInitScript(() => {
            let controleur = null;
            Object.defineProperty(navigator.serviceWorker, 'controller', { configurable: true, get: () => controleur });
            window.__donnerControle = () => {
              controleur = {};
              navigator.serviceWorker.dispatchEvent(new Event('controllerchange'));
            };
          });
          const demandees = new Set();
          let enregistrer = false;
          // Tuiles et glyphes (.pbf) simulés ; style et TileJSON passent au réseau.
          await page.route('https://tiles.openfreemap.org/**', (route) => {
            const url = route.request().url();
            if (!/\.pbf(\?|$)/.test(url)) return route.continue();
            const m = /\/(?:backup_)?planet\/[^/]+\/(\d+)\/(\d+)\/(\d+)\.pbf/.exec(url);
            if (m && enregistrer) demandees.add(`${m[1]}/${m[2]}/${m[3]}`);
            return route.fulfill({ status: 200, body: 'x' });
          });
          await exposerCarte(page);
          await page.goto(`${serveur.base}/lieux/${lieu}/index.html`, { waitUntil: 'domcontentloaded' });
          await attendreCarte(page);
          await page.waitForSelector('.btn-preparer');
          await page.evaluate(() => window.__donnerControle());
          await page.waitForFunction(() => !document.querySelector('.btn-preparer').disabled, { timeout: 5000 });

          enregistrer = true;
          await page.click('.btn-preparer');
          await page.waitForFunction(
            () => /^(Préparer|Prête|Échec|Repréparer)$/.test(document.querySelector('.btn-preparer').textContent),
            { timeout: 90000 },
          );
          enregistrer = false;

          assert.ok(demandees.size > 0, 'La préparation doit demander des tuiles');
          const { tuilesPourPoints } = await import('../../assets/js/hors-ligne.js');
          assert.deepEqual([...demandees].sort(), [...tuilesPourPoints(points)].sort(),
            'La préparation doit demander exactement les tuiles de tuilesPourPoints, ni plus ni moins');

          for (const t of demandees) {
            const [z, x, y] = t.split('/').map(Number);
            assert.ok(z >= 7 && z <= 14, `${t} : zoom hors de 7 à 14`);
            const proche = points.some(([lon, lat]) => {
              const p = tuileDe(lon, lat, z);
              return Math.abs(p.x - x) <= 1 && Math.abs(p.y - y) <= 1;
            });
            assert.ok(proche, `${t} : à plus d'une tuile de tout point de ${lieu}`);
          }
        } finally {
          await contexte.close();
        }
      });
  }

  // Trou relevé à la mesure : sur mobile la Drôme s'ouvre au zoom 7,9, donc en
  // tuiles z7, que le pré-téléchargement (alors z9 à z14) ne contenait pas. La
  // vue initiale doit être dans la liste, z7 et z8 compris.
  test('la Drôme sur mobile : « Préparer » inclut les tuiles z7-8 de la vue initiale',
    { timeout: 120000 }, async () => {
      const { contexte, page } = await nouveauContexte(navigateur, {
        viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block',
      });
      try {
        await page.addInitScript(() => {
          let controleur = null;
          Object.defineProperty(navigator.serviceWorker, 'controller', { configurable: true, get: () => controleur });
          window.__donnerControle = () => {
            controleur = {};
            navigator.serviceWorker.dispatchEvent(new Event('controllerchange'));
          };
        });
        const initiales = new Set();
        const demandees = new Set();
        let enregistrer = false;
        await page.route('https://tiles.openfreemap.org/**', (route) => {
          const url = route.request().url();
          if (!/\.pbf(\?|$)/.test(url)) return route.continue();
          const m = /\/(?:backup_)?planet\/[^/]+\/(\d+)\/(\d+)\/(\d+)\.pbf/.exec(url);
          if (m) (enregistrer ? demandees : initiales).add(`${m[1]}/${m[2]}/${m[3]}`);
          return route.fulfill({ status: 200, body: 'x' });
        });
        await exposerCarte(page);
        await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
        await attendreCarte(page);
        // Laisse la carte demander toutes les tuiles de sa vue initiale. Les
        // réponses sont simulées : on attend l'arrêt du mouvement, pas la fin
        // d'un chargement qui pourrait ne jamais être « complet ».
        await page.waitForFunction(() => !window.__carteTest.isMoving(), { timeout: 10000 });
        await page.waitForTimeout(1500);

        assert.ok([...initiales].some((t) => Number(t.split('/')[0]) <= 8),
          'La vue initiale de la Drôme sur mobile devrait demander des tuiles z7-8 : '
          + 'son zoom d\'ouverture a changé, adapter ce test (viewport ou lieu)');

        await page.waitForSelector('.btn-preparer');
        await page.evaluate(() => window.__donnerControle());
        await page.waitForFunction(() => !document.querySelector('.btn-preparer').disabled, { timeout: 5000 });
        enregistrer = true;
        await page.click('.btn-preparer');
        await page.waitForFunction(
          () => /^(Préparer|Prête|Échec|Repréparer)$/.test(document.querySelector('.btn-preparer').textContent),
          { timeout: 90000 },
        );
        enregistrer = false;

        const manquantes = [...initiales].filter((t) => !demandees.has(t));
        assert.deepEqual(manquantes, [],
          `Tuiles de la vue initiale absentes du pré-téléchargement : ${manquantes.join(', ')}`);
      } finally {
        await contexte.close();
      }
    });
});
