// navigation-historique-mobile.test.js — parcours réels dans un navigateur : l'URL suit la fiche ouverte (?falaise=<slug>), vue mobile.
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

describe('Historique des fiches (?falaise=), mobile', () => {
  const MOBILE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true };
  // Panneau desktop ou popup mobile : le rendu change, l'URL doit se comporter pareil.
  const APPAREILS = [
    { nom: 'mobile', options: MOBILE, fermer: '.maplibregl-popup-close-button' },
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
});
