// hors-ligne.test.js — parcours réels dans un navigateur : résilience réseau : échec de chargement, hors ligne, pré-téléchargement.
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
          const modele = await page.evaluate(() => {
            const url = window.__carteTest.getSource('openmaptiles').tiles[0];
            const m = /\/planet\/([^/]+)\//.exec(url);
            return m ? m[1] : url;
          });
          await page.evaluate((mod) => localStorage.setItem('preparation-hors-ligne',
            JSON.stringify({ date: new Date().toISOString(), modele: mod, nbTuiles: 463 })), modele);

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
