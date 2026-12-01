// navigation-historique-bureau.test.js — parcours réels dans un navigateur : l'URL suit la fiche ouverte (?falaise=<slug>), vue bureau.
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

describe('Historique des fiches (?falaise=), bureau', () => {
  // Panneau desktop ou popup mobile : le rendu change, l'URL doit se comporter pareil.
  const APPAREILS = [
    { nom: 'desktop', options: {}, fermer: '.panneau-falaise-fermer' },
  ];
  const FICHE = '#panneau-falaise.ouvert .popup, .maplibregl-popup .popup';

  const lire = async (page) => {
    const lu = await page.evaluate((sel) => {
      const fiche = document.querySelector(sel);
      return {
        cle: new URLSearchParams(location.search).get('falaise'),
        search: location.search,
        entrees: history.length,
        cleFiche: fiche ? fiche.dataset.cle : null,
        titre: fiche ? (fiche.querySelector('h3') || {}).textContent || null : null,
      };
    }, FICHE);
    // L'URL porte le slug : celui qu'on attend se déduit de la clé de la fiche
    // affichée, avec la vraie fonction du site.
    return { ...lu, slugFiche: lu.cleFiche ? slugFalaise(...lu.cleFiche.split('::')) : null };
  };
  const attendreFiche = (page, ouverte) => page.waitForFunction(
    ([sel, voulue]) => Boolean(document.querySelector(sel)) === voulue, [FICHE, ouverte], { timeout: 10000 });
  const attendreCleDifferente = (page, ancienne) => page.waitForFunction(
    (a) => { const c = new URLSearchParams(location.search).get('falaise'); return Boolean(c) && c !== a; }, ancienne, { timeout: 10000 });
  const cliquer = (page, selecteur) => page.evaluate((s) => document.querySelector(s).click(), selecteur);

  async function demarrer(options, requete = '') {
    const ctx = await nouveauContexte(navigateur, options);
    await exposerCarte(ctx.page);
    await ctx.page.goto(serveur.base + CHEMIN_SORTIE + requete, { waitUntil: 'domcontentloaded' });
    await attendreCarte(ctx.page);
    return ctx;
  }

  for (const { nom, options, fermer } of APPAREILS) {
    test(`${nom} : l'URL suit la fiche, retour la ferme, avant la rouvre`, { timeout: 90000 }, async () => {
      const { contexte, page, erreurs } = await demarrer(options);
      try {
        const avant = await lire(page);
        assert.equal(avant.cle, null, 'Aucune fiche : pas de ?falaise= attendu');

        await ouvrirFalaise(page, REPERES.laTour);
        const ouverte = await lire(page);
        assert.ok(ouverte.cleFiche, "La fiche ne s'est pas ouverte");
        assert.equal(ouverte.cle, ouverte.slugFiche, "L'URL ne porte pas le slug de la fiche ouverte");
        assert.equal(ouverte.entrees, avant.entrees + 1, "L'ouverture doit ajouter exactement une entrée d'historique");

        await page.goBack();
        await attendreFiche(page, false);
        assert.equal((await lire(page)).cle, null, 'Retour : ?falaise= devrait avoir disparu');

        await page.goForward();
        await attendreFiche(page, true);
        const suivant = await lire(page);
        assert.equal(suivant.cle, ouverte.cle, "Avant : la fiche rouverte n'est pas la même");
        assert.equal(suivant.titre, ouverte.titre);
        assert.equal(suivant.entrees, ouverte.entrees, 'Retour puis avant ne doivent rien ajouter');
        assert.deepEqual(erreurs, [], 'Erreurs JavaScript détectées');
      } finally {
        await contexte.close();
      }
    });

    test(`${nom} : changer de fiche ne s'empile pas, fermer ne s'ajoute pas`, { timeout: 120000 }, async () => {
      const { contexte, page, erreurs } = await demarrer(options);
      try {
        await ouvrirFalaise(page, REPERES.laTour);
        const a = await lire(page);

        await ouvrirFalaise(page, REPERES.lesRoches);
        await attendreCleDifferente(page, a.cle);
        const b = await lire(page);
        assert.notEqual(b.cle, a.cle, "L'URL n'a pas suivi la nouvelle fiche");
        assert.equal(b.cle, b.slugFiche, 'URL et fiche affichée divergent');
        assert.equal(b.entrees, a.entrees, "Changer de fiche ne doit pas ajouter d'entrée");

        // Fermeture à la croix : l'URL perd ?falaise= sans nouvelle entrée.
        await cliquer(page, fermer);
        await attendreFiche(page, false);
        const fermee = await lire(page);
        assert.equal(fermee.cle, null, "La croix n'a pas retiré ?falaise=");
        assert.equal(fermee.entrees, b.entrees, "Fermer ne doit pas ajouter d'entrée");

        // Même chose avec Échap, après une réouverture.
        await ouvrirFalaise(page, REPERES.laTour);
        await attendreCleDifferente(page, null);
        const rouverte = await lire(page);
        await page.keyboard.press('Escape');
        await attendreFiche(page, false);
        const apresEchap = await lire(page);
        assert.equal(apresEchap.cle, null, "Échap n'a pas retiré ?falaise=");
        assert.equal(apresEchap.entrees, rouverte.entrees, "Échap ne doit pas ajouter d'entrée");
        assert.deepEqual(erreurs, [], 'Erreurs JavaScript détectées');
      } finally {
        await contexte.close();
      }
    });
  }

  test("un lien direct par slug ouvre la fiche sans ajouter d'entrée", { timeout: 120000 }, async () => {
    // Le slug vient d'une vraie fiche (ce que l'URL porte après ouverture), pas
    // d'un format reconstruit par le test.
    const premier = await demarrer({});
    let slug;
    try {
      await ouvrirFalaise(premier.page, REPERES.laTour);
      slug = (await lire(premier.page)).cle;
    } finally {
      await premier.contexte.close();
    }
    assert.match(slug, /^[a-z0-9]+(-[a-z0-9]+)*$/, `Le slug relevé est mal formé : ${slug}`);

    const { contexte, page } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);
      const reference = (await lire(page)).entrees;

      const lien = await contexte.newPage();
      const erreursLien = [];
      lien.on('pageerror', (e) => erreursLien.push(e.message));
      await lien.goto(`${serveur.base}${CHEMIN_SORTIE}?falaise=${encodeURIComponent(slug)}`, { waitUntil: 'domcontentloaded' });
      await attendreFiche(lien, true);
      await lien.waitForTimeout(500);
      const ouverte = await lire(lien);
      assert.equal(ouverte.slugFiche, slug, "Le lien n'ouvre pas la bonne fiche");
      assert.equal(ouverte.cle, slug, "L'URL du lien a été réécrite");
      assert.equal(ouverte.entrees, reference, "Un lien direct ne doit pas ajouter d'entrée");
      assert.deepEqual(erreursLien, [], 'Erreurs JavaScript détectées');
    } finally {
      await contexte.close();
    }
  });

  test("un ancien lien ?falaise=<clé nom::secteur> n'ouvre plus rien", { timeout: 120000 }, async () => {
    // La clé vient d'une vraie fiche, pas d'un format reconstruit par le test.
    const premier = await demarrer({});
    let ancienne;
    let slug;
    try {
      await ouvrirFalaise(premier.page, REPERES.laTour);
      const lu = await lire(premier.page);
      ancienne = lu.cleFiche;
      slug = lu.slugFiche;
    } finally {
      await premier.contexte.close();
    }
    assert.ok(ancienne.includes('::'), 'Le repère doit avoir une clé de la forme nom::secteur');
    assert.notEqual(ancienne, slug);

    const { contexte, page, erreurs } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(`${serveur.base}${CHEMIN_SORTIE}?falaise=${encodeURIComponent(ancienne)}`, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);
      await page.waitForTimeout(2000);
      const lu = await lire(page);
      assert.equal(lu.cleFiche, null, "L'ancienne clé a ouvert une fiche : le repli devait être retiré");
      assert.equal(lu.cle, ancienne, "Rien n'a changé : l'URL ne doit pas être réécrite");
      assert.deepEqual(erreurs, [], 'Erreurs JavaScript détectées');
    } finally {
      await contexte.close();
    }
  });

  test("une clé inconnue n'ouvre rien, ne plante pas, et une vraie fiche s'ouvre ensuite", { timeout: 90000 }, async () => {
    const { contexte, page, erreurs } = await demarrer({}, '?falaise=falaise-qui-n-existe-pas');
    try {
      await page.waitForTimeout(1500);
      assert.equal((await lire(page)).cleFiche, null, 'Une clé inconnue a ouvert une fiche');

      await ouvrirFalaise(page, REPERES.lesRoches);
      await attendreFiche(page, true);
      const ouverte = await lire(page);
      assert.equal(ouverte.cle, ouverte.slugFiche, "La fiche ouverte après une clé inconnue n'est pas dans l'URL");
      assert.deepEqual(erreurs, [], 'Erreurs JavaScript détectées');
    } finally {
      await contexte.close();
    }
  });

  test("?pratique= est conservé à l'ouverture et à la fermeture", { timeout: 90000 }, async () => {
    const { contexte, page, erreurs } = await demarrer({}, '?pratique=sportive');
    try {
      await ouvrirFalaise(page, REPERES.lesRoches);
      const ouverte = await lire(page);
      const params = new URLSearchParams(ouverte.search);
      assert.equal(params.get('pratique'), 'sportive', "?pratique= perdu à l'ouverture");
      assert.equal(params.get('falaise'), ouverte.slugFiche);

      await cliquer(page, '.panneau-falaise-fermer');
      await attendreFiche(page, false);
      assert.equal(new URLSearchParams((await lire(page)).search).get('pratique'), 'sportive', '?pratique= perdu à la fermeture');
      assert.deepEqual(erreurs, [], 'Erreurs JavaScript détectées');
    } finally {
      await contexte.close();
    }
  });

  test("retour/avant rapides : pas de boucle, URL et fiche restent d'accord", { timeout: 90000 }, async () => {
    const { contexte, page, erreurs } = await demarrer({});
    try {
      await ouvrirFalaise(page, REPERES.laTour);
      const ouverte = await lire(page);
      assert.ok(ouverte.cle, "L'URL ne porte pas la fiche ouverte : la rafale ne testerait rien");
      // goBack/goForward enchaînés sans attendre l'état de la fiche entre deux.
      // Pas history.back() en rafale dans la page : la traversée est asynchrone,
      // un forward() lancé aussitôt n'a encore rien à rejouer et deux back()
      // sortent de la page.
      for (let i = 0; i < 3; i++) {
        await page.goBack();
        await page.goForward();
      }
      await page.waitForTimeout(1500);
      const apres = await lire(page);
      assert.equal(apres.cle, ouverte.cle, "Après une rafale, l'URL ne désigne plus la même fiche");
      assert.equal(apres.slugFiche, apres.cle, 'URL et fiche affichée divergent après la rafale');
      assert.equal(apres.entrees, ouverte.entrees, "La rafale a modifié l'historique");
      assert.deepEqual(erreurs, [], 'Erreurs JavaScript détectées');
    } finally {
      await contexte.close();
    }
  });
});
