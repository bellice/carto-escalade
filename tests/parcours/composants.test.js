// composants.test.js — parcours réels dans un navigateur : Custom Elements <bouton-gps> et <poignee-fiche>.
// Un fichier par thème : node les lance en parallèle (voir tests/LISEZMOI.md).
// Nécessite une connexion : le style du fond de carte vient d'OpenFreeMap.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

import { demarrerServeur } from '../serveur.js';
import {
  REPERES, CHEMIN_SORTIE, exposerCarte, attendreCarte, ouvrirFalaise,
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

// <bouton-gps> (assets/js/bouton-gps.js) : copie des coordonnées GPS d'une fiche.
describe('Composant <bouton-gps>', () => {
  const COORDONNEES = `${REPERES.lesRoches.coord[1].toFixed(5)}, ${REPERES.lesRoches.coord[0].toFixed(5)}`;

  test('copie les coordonnées au clic, à Entrée et à Espace, et l\'annonce', { timeout: 120000 }, async () => {
    const contexte = await navigateur.newContext({
      viewport: { width: 1280, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'],
    });
    const page = await contexte.newPage();
    const erreurs = [];
    page.on('pageerror', (e) => erreurs.push(e.message));
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);
      await ouvrirFalaise(page, REPERES.lesRoches);

      const composant = page.locator('.popup bouton-gps').first();
      const bouton = composant.locator('button.gps-copie');
      const structure = await composant.evaluate((el) => ({
        defini: customElements.get('bouton-gps') !== undefined,
        ombre: el.shadowRoot,
        parent: el.querySelector('button')?.parentElement.tagName,
        valeur: el.querySelector('.gps-valeur').textContent,
      }));
      assert.equal(structure.defini, true, '<bouton-gps> doit être défini à l\'ouverture de la première fiche');
      assert.equal(structure.ombre, null, 'Pas de Shadow DOM');
      assert.equal(structure.parent, 'BOUTON-GPS', 'Le <button> natif doit être dans <bouton-gps>');
      assert.equal(structure.valeur, COORDONNEES, 'La valeur affichée doit être les coordonnées de la falaise');

      const action = () => page.evaluate(() => document.querySelector('.popup .gps-action').textContent);
      const modes = [
        ['clic', () => bouton.click()],
        ['Entrée', async () => { await bouton.focus(); await page.keyboard.press('Enter'); }],
        ['Espace', async () => { await bouton.focus(); await page.keyboard.press('Space'); }],
      ];
      for (const [mode, activer] of modes) {
        await page.evaluate(() => navigator.clipboard.writeText('vide'));
        await activer();
        await page.waitForFunction(() => document.querySelector('.popup .gps-action').textContent === 'Copié !', null, { timeout: 3000 });
        assert.equal(await page.evaluate(() => navigator.clipboard.readText()), COORDONNEES, `${mode} : le presse-papiers doit contenir les coordonnées`);
        assert.equal(await bouton.evaluate((el) => el.classList.contains('copied')), true, `${mode} : état « copied » attendu`);
        assert.equal(await page.evaluate(() => document.querySelector('.popup .gps-valeur').textContent), COORDONNEES,
          `${mode} : la valeur doit rester affichée pendant la confirmation`);
        // Annonce : une région role="status", car le nom du bouton (aria-label) ne change pas.
        await page.waitForFunction(() => /copiées/.test(document.querySelector('.popup bouton-gps [role="status"]').textContent), null, { timeout: 3000 });
        assert.ok((await composant.locator('[role="status"]').textContent()).includes(COORDONNEES), `${mode} : l'annonce doit citer les coordonnées`);
        await page.waitForFunction(() => document.querySelector('.popup .gps-action').textContent === 'Copier', null, { timeout: 4000 });
        assert.equal(await action(), 'Copier', `${mode} : le mot d'action doit revenir à « Copier »`);
      }

      // Focus au clavier : le même contour de 2 px que les autres boutons.
      await bouton.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      const focus = await page.evaluate(() => {
        const el = document.activeElement;
        const cs = getComputedStyle(el);
        return { estBouton: el.matches('bouton-gps > button.gps-copie'), style: cs.outlineStyle, largeur: cs.outlineWidth };
      });
      assert.equal(focus.estBouton, true, 'Le focus clavier doit atteindre le <button>');
      assert.notEqual(focus.style, 'none', 'Le bouton focalisé doit avoir un contour visible');
      assert.equal(focus.largeur, '2px', 'Contour de 2 px, comme les autres boutons');
      assert.deepEqual(erreurs, [], 'Aucune erreur de page pendant la copie');
    } finally {
      await contexte.close();
    }
  });

  // Amélioration progressive : le module est chargé par import() sans bloquer la
  // carte. S'il manque (réseau), la carte démarre et le bouton reste un <button>
  // natif, focusable, qui ne copie simplement pas.
  test('sans le module du composant, la carte démarre et le bouton reste un bouton natif', { timeout: 120000 }, async () => {
    const contexte = await navigateur.newContext({
      viewport: { width: 1280, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'],
    });
    const page = await contexte.newPage();
    const erreurs = [];
    page.on('pageerror', (e) => erreurs.push(e.message));
    try {
      await page.route('**/assets/js/bouton-gps.js', (route) => route.abort());
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);
      await ouvrirFalaise(page, REPERES.lesRoches);

      const bouton = page.locator('.popup bouton-gps button.gps-copie').first();
      const etat = await page.evaluate(() => ({
        defini: customElements.get('bouton-gps') !== undefined,
        tag: document.querySelector('.popup bouton-gps button.gps-copie')?.tagName ?? null,
        annonce: document.querySelector('.popup bouton-gps [role="status"]'),
      }));
      assert.equal(etat.defini, false, 'Le composant ne doit pas être défini : son module est bloqué');
      assert.equal(etat.tag, 'BUTTON', 'Le bouton natif doit être présent sans le composant');
      assert.equal(etat.annonce, null, 'Sans composant, aucune région d\'annonce');

      await bouton.focus();
      assert.equal(await page.evaluate(() => document.activeElement.matches('button.gps-copie')), true, 'Le bouton natif doit rester focusable');
      await page.evaluate(() => navigator.clipboard.writeText('vide'));
      await page.keyboard.press('Enter');
      await bouton.click();
      await page.waitForTimeout(400);
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'vide', 'Sans le composant, rien n\'est copié');
      assert.equal(await page.evaluate(() => document.querySelector('.popup .gps-action').textContent), 'Copier', 'Aucune confirmation sans le composant');
      assert.deepEqual(erreurs, [], 'Un clic sur le bouton natif ne doit produire aucune erreur');
    } finally {
      await contexte.close();
    }
  });

  // Le module est importé sans bloquer la carte : une fiche peut s'ouvrir avant que
  // <bouton-gps> soit défini. Le navigateur la met alors à niveau à la définition,
  // sans customElements.upgrade ni réouverture de la fiche.
  test('une fiche ouverte avant la définition du composant est mise à niveau ensuite', { timeout: 120000 }, async () => {
    const contexte = await navigateur.newContext({
      viewport: { width: 1280, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'],
    });
    const page = await contexte.newPage();
    const erreurs = [];
    page.on('pageerror', (e) => erreurs.push(e.message));
    try {
      // Retard supérieur au temps de démarrage de la carte, pour que la fiche s'ouvre d'abord.
      await page.route('**/assets/js/bouton-gps.js', async (route) => {
        await new Promise((resoudre) => setTimeout(resoudre, 12000));
        await route.continue();
      });
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);
      await ouvrirFalaise(page, REPERES.lesRoches);

      const avant = await page.evaluate(() => ({
        defini: customElements.get('bouton-gps') !== undefined,
        annonce: document.querySelector('.popup bouton-gps [role="status"]') !== null,
      }));
      assert.equal(avant.defini, false, 'Le test suppose la fiche ouverte avant la définition (retard insuffisant ?)');
      assert.equal(avant.annonce, false, "Avant la définition, le bouton est natif : pas de région d'annonce");

      const bouton = page.locator('.popup bouton-gps button.gps-copie').first();
      await page.evaluate(() => navigator.clipboard.writeText('vide'));
      await bouton.click();
      await page.waitForTimeout(300);
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'vide', "Avant la définition, rien n'est copié");

      await page.waitForFunction(() => customElements.get('bouton-gps') !== undefined, null, { timeout: 30000 });
      await page.waitForFunction(() => document.querySelector('.popup bouton-gps [role="status"]') !== null, null, { timeout: 3000 });
      await bouton.click();
      await page.waitForFunction(() => document.querySelector('.popup .gps-action').textContent === 'Copié !', null, { timeout: 3000 });
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), COORDONNEES, 'Après la mise à niveau, la même fiche doit copier');
      assert.deepEqual(erreurs, [], 'Aucune erreur de page');
    } finally {
      await contexte.close();
    }
  });
});

// <poignee-fiche> (assets/js/poignee-fiche.js) : la poignée qui replie la fiche mobile.
describe('Composant <poignee-fiche>', () => {
  const MOBILE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true };

  async function ouvrirMobile(page, repere = REPERES.lesRoches) {
    await exposerCarte(page);
    await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
    await attendreCarte(page);
    await ouvrirFalaise(page, repere);
  }

  // État observable d'une fiche : ce que lit un lecteur d'écran et ce que voit l'œil.
  const lire = (page) => page.evaluate(() => {
    const contenu = document.querySelector('.maplibregl-popup-content');
    const bouton = document.querySelector('.popup .poignee-fiche');
    const rc = contenu.getBoundingClientRect();
    const rb = bouton.getBoundingClientRect();
    return {
      reduite: contenu.classList.contains('fiche-reduite'),
      ariaExpanded: bouton.getAttribute('aria-expanded'),
      nom: bouton.getAttribute('aria-label'),
      texte: bouton.querySelector('.poignee-texte').textContent,
      maxHauteur: Number.parseFloat(getComputedStyle(contenu).maxHeight),
      hauteur: rc.height, bas: rc.bottom, hautBouton: rb.top - rc.top,
      hauteurFenetre: window.innerHeight,
      // Blocs de la fiche, en px depuis le haut de la feuille : les hauteurs
      // réduite et dépliée doivent s'arrêter entre deux blocs.
      finColonnes: (() => { const c = contenu.querySelector('.fiche-infos-cols'); return c.offsetTop + c.offsetHeight; })(),
      debutAcces: contenu.querySelector('.fiche-infos .fiche-groupe-suivant').offsetTop,
    };
  });

  test('replie et déplie la fiche mobile au clic, à Entrée et à Espace', { timeout: 120000 }, async () => {
    const contexte = await navigateur.newContext(MOBILE);
    const page = await contexte.newPage();
    const erreurs = [];
    page.on('pageerror', (e) => erreurs.push(e.message));
    try {
      await ouvrirMobile(page);
      const poignee = page.locator('.popup .poignee-fiche').first();

      const structure = await page.evaluate(() => {
        const hote = document.querySelector('.popup poignee-fiche');
        return { defini: customElements.get('poignee-fiche') !== undefined, ombre: hote.shadowRoot, enfant: hote.querySelector('button')?.className };
      });
      assert.equal(structure.defini, true, '<poignee-fiche> doit être défini à l\'ouverture de la première fiche');
      assert.equal(structure.ombre, null, 'Pas de Shadow DOM');
      assert.equal(structure.enfant, 'poignee-fiche', 'Le <button> natif doit être dans <poignee-fiche>');

      const deplie = await lire(page);
      assert.deepEqual([deplie.reduite, deplie.ariaExpanded, deplie.nom, deplie.texte], [false, 'true', 'Voir moins d’informations', 'Voir moins'], 'Fiche ouverte : dépliée');
      assert.ok(deplie.maxHauteur <= 0.6 * deplie.hauteurFenetre + 1, `plafond déplié : au plus 60 % de l'écran, obtenu ${deplie.maxHauteur}px`);
      assert.ok(deplie.maxHauteur > deplie.finColonnes, 'La fiche dépliée doit être plus haute que ses colonnes');

      const modes = [
        ['clic', () => poignee.click()],
        ['Entrée', async () => { await poignee.focus(); await page.keyboard.press('Enter'); }],
        ['Espace', async () => { await poignee.focus(); await page.keyboard.press('Space'); }],
        ['clic', () => poignee.click()],
      ];
      let replie = false;
      for (const [mode, activer] of modes) {
        await activer();
        replie = !replie;
        await page.waitForTimeout(450); // transition de la feuille : 0,2 s
        const e = await lire(page);
        assert.equal(e.reduite, replie, `${mode} : classe fiche-reduite ${replie ? 'attendue' : 'absente'}`);
        assert.equal(e.ariaExpanded, String(!replie), `${mode} : aria-expanded`);
        assert.equal(e.nom, replie ? 'Voir plus d’informations' : 'Voir moins d’informations', `${mode} : nom accessible`);
        assert.equal(e.texte, replie ? 'Voir plus' : 'Voir moins', `${mode} : texte`);
        if (replie) {
          // La coupure tombe entre deux blocs : après les colonnes, avant l'Accès.
          assert.ok(e.maxHauteur >= e.finColonnes - 0.5 && e.maxHauteur <= e.debutAcces + 0.5,
            `${mode} : fiche réduite à ${e.maxHauteur}px, attendu entre ${e.finColonnes}px (fin des colonnes) et ${e.debutAcces}px (début de l'Accès)`);
        } else {
          assert.ok(Math.abs(e.maxHauteur - deplie.maxHauteur) < 1, `${mode} : plafond déplié inchangé (${e.maxHauteur}px contre ${deplie.maxHauteur}px)`);
        }
        // Position : la feuille reste ancrée en bas, la poignée en haut de la feuille.
        assert.ok(Math.abs(e.bas - deplie.bas) < 1.5, `${mode} : la feuille doit rester ancrée en bas (${e.bas} contre ${deplie.bas})`);
        assert.ok(Math.abs(e.hautBouton - deplie.hautBouton) < 1.5, `${mode} : la poignée doit rester en haut de la feuille`);
        assert.equal(replie ? e.hauteur < deplie.hauteur : Math.abs(e.hauteur - deplie.hauteur) < 1.5, true, `${mode} : hauteur de la feuille`);
      }

      // Focus au clavier : contour de 2 px sur la barre visible de la poignée (::before),
      // pas sur la zone tactile, large, qui recouvre l’en-tête.
      await poignee.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      const focus = await page.evaluate(() => {
        const el = document.activeElement;
        const cs = getComputedStyle(el, '::before');
        return { estPoignee: el.matches('poignee-fiche > button.poignee-fiche'), style: cs.outlineStyle, largeur: cs.outlineWidth };
      });
      assert.equal(focus.estPoignee, true, 'Le focus clavier doit atteindre le <button>');
      assert.notEqual(focus.style, 'none', 'La poignée focalisée doit avoir un contour visible');
      assert.equal(focus.largeur, '2px', 'Contour de 2 px, comme les autres boutons');
      assert.deepEqual(erreurs, [], 'Aucune erreur de page');
    } finally {
      await contexte.close();
    }
  });

  test('l\'état replié ou déplié est partagé d\'une fiche à l\'autre', { timeout: 120000 }, async () => {
    const contexte = await navigateur.newContext(MOBILE);
    const page = await contexte.newPage();
    try {
      await ouvrirMobile(page, REPERES.lesRoches);
      const titre = () => page.evaluate(() => document.querySelector('.popup h3').textContent);
      const premiere = await titre();
      await page.locator('.popup .poignee-fiche').first().click();
      await page.waitForTimeout(450);
      assert.equal((await lire(page)).reduite, true, 'Première fiche repliée');

      // Une autre fiche s'ouvre repliée : le choix suit l'utilisateur.
      await ouvrirFalaise(page, REPERES.laTour);
      assert.notEqual(await titre(), premiere, 'Une autre fiche doit être ouverte');
      let e = await lire(page);
      assert.deepEqual([e.reduite, e.ariaExpanded, e.nom, e.texte], [true, 'false', 'Voir plus d’informations', 'Voir plus'], 'La deuxième fiche s\'ouvre repliée');

      await page.locator('.popup .poignee-fiche').first().click();
      await page.waitForTimeout(450);
      assert.equal((await lire(page)).reduite, false, 'Deuxième fiche dépliée');

      // Et dépliée pour la suivante.
      await ouvrirFalaise(page, REPERES.chironne);
      e = await lire(page);
      assert.deepEqual([e.reduite, e.ariaExpanded, e.nom, e.texte], [false, 'true', 'Voir moins d’informations', 'Voir moins'], 'La troisième fiche s\'ouvre dépliée');

      // Le détail des voies déplie localement, puis restaure l'état choisi (replié).
      await page.locator('.popup .poignee-fiche').first().click();
      await page.waitForTimeout(450);
      await page.locator('.btn-voir-detail-voies').first().click({ timeout: 8000 });
      await page.waitForSelector('.fiche-voies-detail', { timeout: 5000 });
      assert.equal((await lire(page)).reduite, false, 'Le détail des voies déplie la fiche');
      await page.locator('.btn-retour-fiche').click();
      await page.waitForTimeout(450);
      e = await lire(page);
      assert.deepEqual([e.reduite, e.ariaExpanded, e.texte], [true, 'false', 'Voir plus'], 'Au retour du détail, l\'état replié choisi est restauré');
    } finally {
      await contexte.close();
    }
  });

  // Amélioration progressive : le module est importé sans bloquer la carte. S'il
  // manque, la carte démarre et la poignée reste un <button> natif, focusable.
  test('sans le module du composant, la poignée reste un bouton natif qui ne replie pas', { timeout: 120000 }, async () => {
    const contexte = await navigateur.newContext(MOBILE);
    const page = await contexte.newPage();
    const erreurs = [];
    page.on('pageerror', (e) => erreurs.push(e.message));
    try {
      await page.route('**/assets/js/poignee-fiche.js', (route) => route.abort());
      await ouvrirMobile(page);
      assert.equal(await page.evaluate(() => customElements.get('poignee-fiche') !== undefined), false, 'Le composant ne doit pas être défini');
      const poignee = page.locator('.popup .poignee-fiche').first();
      await poignee.focus();
      assert.equal(await page.evaluate(() => document.activeElement.matches('button.poignee-fiche')), true, 'Le bouton natif doit rester focusable');
      await page.keyboard.press('Enter');
      await poignee.click();
      await page.waitForTimeout(450);
      const e = await lire(page);
      assert.deepEqual([e.reduite, e.ariaExpanded, e.texte], [false, 'true', 'Voir moins'], 'Sans le composant, rien ne se replie');
      assert.deepEqual(erreurs, [], 'Un clic sur le bouton natif ne doit produire aucune erreur');
    } finally {
      await contexte.close();
    }
  });

  // Une fiche peut s'ouvrir avant la définition du composant (import() sans blocage).
  // L'attribut `reduite`, posé par l'application, est alors lu à la mise à niveau.
  test('l\'état posé avant la définition du composant est rendu à sa mise à niveau', { timeout: 120000 }, async () => {
    const contexte = await navigateur.newContext(MOBILE);
    const page = await contexte.newPage();
    try {
      await page.route('**/assets/js/poignee-fiche.js', async (route) => {
        await new Promise((resoudre) => setTimeout(resoudre, 12000));
        await route.continue();
      });
      await ouvrirMobile(page);
      assert.equal(await page.evaluate(() => customElements.get('poignee-fiche') !== undefined), false, 'Le test suppose la fiche ouverte avant la définition');
      // Ce que fait synchroniserPoignee quand la fiche s'ouvre alors que l'état partagé est « replié ».
      await page.evaluate(() => document.querySelector('.popup poignee-fiche').setAttribute('reduite', ''));
      assert.equal((await lire(page)).ariaExpanded, 'true', 'Avant la définition, le bouton natif ne reflète rien');

      await page.waitForFunction(() => customElements.get('poignee-fiche') !== undefined, null, { timeout: 30000 });
      await page.waitForFunction(() => document.querySelector('.popup .poignee-fiche').getAttribute('aria-expanded') === 'false', null, { timeout: 3000 });
      const e = await lire(page);
      assert.deepEqual([e.ariaExpanded, e.nom, e.texte], ['false', 'Voir plus d’informations', 'Voir plus'], 'À la mise à niveau, la poignée doit refléter l\'attribut');
    } finally {
      await contexte.close();
    }
  });
});
