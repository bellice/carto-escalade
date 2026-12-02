// mobile.test.js — parcours réels dans un navigateur : affichage mobile et cibles tactiles (375 px et moins).
// Un fichier par thème : node les lance en parallèle (voir tests/LISEZMOI.md).
// Nécessite une connexion : le style du fond de carte vient d'OpenFreeMap.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

import { demarrerServeur } from '../serveur.js';
import {
  trouverLieux, REPERES, CHEMIN_SORTIE, exposerCarte, attendreCarte, ouvrirFalaise, nouveauContexte,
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

// Au parking, les deux gestes utiles sont « Itinéraire » et le relevé GPS.
// Ils étaient poussés hors de l'écran par la liste des secteurs desservis :
// au parking principal de Pen-Hir, 45 liens occupaient 396 px alors que la
// partie visible de la fiche mobile en fait 380. La liste se replie désormais
// au-delà d'un seuil ; ce test vérifie l'effet, pas le mécanisme.
describe('Fiche parking chargée', () => {
  for (const lieu of LIEUX) {
    test(`${lieu} : le parking le plus fourni garde ses actions visibles`, { timeout: 90000 }, async () => {
      const { contexte, page } = await nouveauContexte(navigateur, { viewport: { width: 390, height: 844 } });
      try {
        await exposerCarte(page);
        await page.goto(`${serveur.base}/lieux/${lieu}/index.html`, { waitUntil: 'domcontentloaded' });
        await attendreCarte(page);

        // Le parking qui dessert le plus de secteurs : c'est lui qui fait mal.
        const cible = await page.evaluate(async () => {
          const geo = await (await fetch('data.geojson')).json();
          const compte = new Map();
          for (const f of geo.features) {
            for (const nom of f.properties.parking_associe || []) {
              compte.set(nom, (compte.get(nom) || 0) + 1);
            }
          }
          const [nom, n] = [...compte.entries()].sort((a, b) => b[1] - a[1])[0] || [];
          // Distingué de "marqueur introuvable" (aucun parking_associe DU
          // TOUT dans ce data.geojson, PAS juste le plus fourni des deux qui
          // manquerait) : un lieu publié avant la fin de sa saisie peut
          // légitimement n'avoir encore aucun parking (voir docs/contribuer.md,
          // « Ajouter un lieu ») — rien à tester ici tant que ce n'est pas le
          // cas, mais un marqueur manquant pour un nom qui EXISTE dans les
          // données reste le bug qu'était ce test.
          if (!nom) return { pasDeParking: true };
          const el = [...document.querySelectorAll('.maplibregl-marker')]
            .find((e) => (e.getAttribute('aria-label') || '').includes(nom));
          if (!el) return null;
          el.click();
          return { nom, n };
        });
        if (cible?.pasDeParking) return;
        assert.ok(cible, `${lieu} : aucun marqueur de parking trouvé`);

        await page.waitForSelector('.popup .actions', { timeout: 10000 });
        await page.waitForTimeout(400);

        const vu = await page.evaluate(() => {
          const pop = document.querySelector('.popup');
          const act = pop.querySelector('.actions');
          const r = act.getBoundingClientRect();
          return {
            actionsVisibles: r.top >= 0 && r.bottom <= innerHeight,
            basActions: Math.round(r.bottom),
            vue: innerHeight,
          };
        });
        assert.equal(vu.actionsVisibles, true,
          `${lieu} : « ${cible.nom} » dessert ${cible.n} secteurs et repousse ses actions ` +
          `jusqu'à ${vu.basActions}px sur une vue de ${vu.vue}px — replier la liste.`);
      } finally {
        await contexte.close();
      }
    });
  }
});

// WCAG 2.5.8 : 24px minimum pour une cible de pointage. Le site s'impose 44px
// AU DOIGT — c'est une contrainte tactile, pas universelle (voir le
// commentaire du bloc @media (pointer: coarse) dans assets/css/), d'où la
// mesure en contexte tactile.
// Défaut réel : « ← Accueil », seule sortie de la carte, faisait 74x16 — la
// plus petite cible de la page, à côté d'un bouton « Préparer » à 44px.
// La zone attrapable n'est pas toujours la boîte visible : deux contrôles
// l'étendent par un ::after transparent, pour ne pas encombrer la carte.
describe('Cibles tactiles', () => {
  const PAGES = ['/index.html', '/404.html', ...LIEUX.map((l) => `/lieux/${l}/index.html`)];
  for (const page of PAGES) {
    test(`${page} : aucune cible sous 24px au doigt`, { timeout: 90000 }, async () => {
      const carte = !['/index.html', '/404.html'].includes(page);
      const { contexte, page: onglet } = await nouveauContexte(navigateur,
        { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      try {
        if (carte) await exposerCarte(onglet);
        // networkidle et non domcontentloaded : à DCL la feuille de style
        // peut ne pas être appliquée, et tout se mesurerait avant les règles.
        await onglet.goto(serveur.base + page, { waitUntil: carte ? 'domcontentloaded' : 'networkidle' });
        if (carte) { await attendreCarte(onglet); await onglet.waitForTimeout(800); }

        const petits = await onglet.evaluate(() => {
          const out = [];
          for (const el of document.querySelectorAll('a, button, input, select, summary, [role=button]')) {
            // Les noms de site sont exemptés au titre du « contrôle
            // équivalent » de WCAG 2.5.8 : la recherche centre sur un site
            // aussi bien qu'eux, et elle est conforme. Les agrandir captait
            // les clics destinés aux falaises en dessous — mesuré, 8 points
            // sur 20. Voir le commentaire de .label-site dans assets/css/.
            // Idem pour les noms de secteur, cliquables comme .label-site
            // depuis peu : même exception « contrôle équivalent » — la
            // recherche trouve aussi un secteur par nom et son bouton
            // « Voir » ouvre sa fiche.
            if (el.classList.contains('label-site') || el.classList.contains('label-secteur')) continue;
            const b = el.getBoundingClientRect();
            if (!b.width) continue;
            const ap = getComputedStyle(el, '::after');
            const etendue = (ap.content && ap.content !== 'none' && ap.position === 'absolute')
              ? (parseFloat(ap.height) || 0) : 0;
            const h = Math.max(b.height, etendue);
            if (h < 24 || b.width < 24) {
              out.push(`${Math.round(b.width)}x${Math.round(h)} « ${(el.getAttribute('aria-label') || el.textContent || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 30)} »`);
            }
          }
          return out;
        });
        assert.deepEqual(petits, [],
          `${page} : cible(s) sous 24px au doigt — ${petits.join(' | ')}`);
      } finally {
        await contexte.close();
      }
    });
  }
});

// Le nom complet du lieu s'affiche dès 641px, la forme courte en dessous.
// Le test qui compte est celui de 641px : c'est la largeur la plus étroite où
// le nom complet est montré, donc celle où un futur nom de région trop long
// se ferait tronquer. Il échouera alors en disant lequel raccourcir, plutôt
// que de laisser un « Vallée de la Drôme et Di… » partir en ligne.
describe('Nom du lieu selon la largeur', () => {
  for (const lieu of LIEUX) {
    test(`${lieu} : le nom bascule sans jamais déborder`, { timeout: 90000 }, async () => {
      for (const [largeur, attendu] of [[641, 'titre-long'], [640, 'titre-court'], [390, 'titre-court']]) {
        const { contexte, page } = await nouveauContexte(navigateur, { viewport: { width: largeur, height: 700 } });
        try {
          await page.goto(`${serveur.base}/lieux/${lieu}/index.html`, { waitUntil: 'domcontentloaded' });
          await page.waitForSelector('.btn-preparer', { timeout: 20000 });

          const r = await page.evaluate(() => {
            // Pire cas réel : c'est le libellé le plus large que le bouton
            // puisse prendre, donc le budget minimal laissé au titre.
            document.querySelector('.btn-preparer').textContent = 'Espace plein';
            const h1 = document.querySelector('.map-header .titre');
            const visibles = [...h1.querySelectorAll('span')]
              .filter((e) => getComputedStyle(e).display !== 'none');
            return {
              classes: visibles.map((e) => e.className),
              texte: visibles.map((e) => e.textContent).join(''),
              tronque: h1.scrollWidth > h1.clientWidth + 1,
              deborde: document.documentElement.scrollWidth > document.documentElement.clientWidth,
            };
          });

          assert.deepEqual(r.classes, [attendu],
            `${lieu} à ${largeur}px : ${r.classes.length} libellé(s) visible(s) (${r.classes.join(', ')}), attendu « ${attendu} » seul`);
          assert.equal(r.deborde, false, `${lieu} à ${largeur}px : débordement horizontal`);
          // À 641px le nom complet vient d'apparaître : s'il ne tient pas là,
          // il ne tiendra nulle part où on le montre.
          if (largeur === 641) {
            assert.equal(r.tronque, false,
              `${lieu} : « ${r.texte} » est tronqué à 641px, la largeur la plus étroite où le nom ` +
              "complet s'affiche. Raccourcir ce nom, ou relever le seuil dans assets/css/.");
          }
        } finally {
          await contexte.close();
        }
      }
    });
  }
});

describe('Légende sur mobile', () => {
  // Deux débordements distincts sont déjà passés par là, d'où les DEUX
  // largeurs testées :
  //  - mobile : le correctif iOS (champs à 16 px) avait fait gonfler le
  //    <select>, qui se dimensionne sur son option la plus longue — 297 px
  //    dans une colonne de 280 ;
  //  - bureau : input[type=range] porte un margin:2px de la feuille de style
  //    du navigateur, que width:100% et box-sizing ne rattrapent pas.
  test('aucun débordement horizontal, mode cotation compris', { timeout: 120000 }, async () => {
    for (const vue of [
      { largeur: 390, hauteur: 844, tactile: true, nom: 'mobile' },
      { largeur: 1280, hauteur: 900, tactile: false, nom: 'bureau' },
    ]) {
      const contexte = await navigateur.newContext({
        viewport: { width: vue.largeur, height: vue.hauteur },
        hasTouch: vue.tactile, isMobile: vue.tactile,
      });
      const page = await contexte.newPage();
      try {
        await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('.maplibregl-canvas', { timeout: 30000 });
        await page.waitForTimeout(2500);

        // Sur mobile, #legende-contenu n'existe visuellement que dans le
        // panneau "Filtres" plein écran (voir assets/css/) — l'atteindre
        // avant de mesurer, sinon scrollWidth/clientWidth valent 0 tous les
        // deux (élément non rendu) et le test ne vérifie plus rien.
        if (vue.tactile) await page.click('#btn-vue-filtres');

        const deborde = () => page.evaluate(() => {
          const el = document.querySelector('.legende-contenu');
          return el.scrollWidth > el.clientWidth;
        });
        assert.equal(await deborde(), false, `Débordement de la légende au chargement (${vue.nom})`);

        // Touche une borne pour peupler/afficher la fourchette réellement
        // large (voir preparerFourchette, carte.js) — plus de 5e option
        // "cotation" à choisir dans un select.
        await page.selectOption('#cotation-min', { index: 1 });
        await page.waitForTimeout(700);
        assert.equal(await deborde(), false, `Débordement une fois la fourchette affichée (${vue.nom})`);
      } finally {
        await contexte.close();
      }
    }
  });

  test('le bouton ne reste pas surligné après un tap', { timeout: 90000 }, async () => {
    // Viewport large (>640px) mais tactile : simule un écran tactile en mise
    // en page desktop (tablette/PC à écran tactile), le contexte réel où ce
    // bouton existe. Sous 640px il est masqué — la bascule Carte/Filtres y
    // joue ce rôle, avec un fond qui change VOLONTAIREMENT à l'état actif
    // (aria-pressed), ce que ce test ne doit pas confondre avec un survol
    // resté collé.
    const contexte = await navigateur.newContext({
      viewport: { width: 900, height: 900 }, hasTouch: true, isMobile: false,
    });
    const page = await contexte.newPage();
    try {
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.maplibregl-canvas', { timeout: 30000 });
      await page.waitForTimeout(2500);

      const fondNormal = await page.evaluate(() =>
        getComputedStyle(document.querySelector('.legende-toggle')).backgroundColor);

      await (await page.$('.legende-toggle')).tap();
      await page.waitForTimeout(500);

      const apres = await page.evaluate(() => {
        const b = document.querySelector('.legende-toggle');
        return {
          fond: getComputedStyle(b).backgroundColor,
          hauteur: Math.round(b.getBoundingClientRect().height),
          anneau: b.matches(':focus-visible'),
        };
      });
      assert.equal(apres.fond, fondNormal,
        'Le fond de survol reste collé après un tap — règle :hover non protégée par (hover: hover)');
      assert.equal(apres.anneau, false,
        'Pas d\'anneau de focus au tactile (il doit rester réservé au clavier)');
      assert.ok(apres.hauteur >= 44, `Cible tactile de ${apres.hauteur}px, minimum 44px`);
    } finally {
      await contexte.close();
    }
  });
});

describe('En-tête sur mobile', () => {
  // Régression réelle : une fois la carte préparée, le bouton passait de
  // « Hors-ligne » (98px) à « Hors-ligne 28/08 » (144px). Le lien de retour
  // n'avait pas flex-shrink:0 — flex le rétrécissait à 62px, sous la largeur
  // de son propre texte, qui repassait sur DEUX lignes. D'où la flèche qui
  // « se décalait » et le titre coupé.
  // On teste l'invariant plutôt que l'état : quel que soit le libellé porté
  // par le bouton, la navigation ne doit pas bouger. C'est aussi vrai pour
  // les libellés d'erreur, qu'on ne peut pas déclencher facilement.
  test('aucun libellé du bouton ne déforme la navigation', { timeout: 90000 }, async () => {
    const contexte = await navigateur.newContext({
      viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true,
    });
    const page = await contexte.newPage();
    try {
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.maplibregl-canvas', { timeout: 30000 });
      await page.waitForTimeout(2500);

      const depart = await page.evaluate(() => {
        const b = document.querySelector('.btn-preparer');
        return { libelle: b.textContent, aria: b.getAttribute('aria-label'), title: b.title };
      });
      // Un substantif seul (« Hors-ligne ») se lit comme un STATUT dans un
      // en-tête ; le libellé au repos doit nommer l'action.
      assert.equal(depart.libelle, 'Préparer',
        'Le libellé au repos doit être un verbe d\'action');
      assert.ok(depart.aria && depart.aria.length > depart.libelle.length,
        'aria-label doit porter l\'action complète');
      assert.equal(depart.title, depart.aria,
        'title et aria-label ne doivent pas diverger');

      const mesurer = (libelle) => page.evaluate((txt) => {
        const btn = document.querySelector('.btn-preparer');
        if (txt !== null) btn.textContent = txt;
        const lien = document.querySelector('.map-header a').getBoundingClientRect();
        return {
          lienLargeur: Math.round(lien.width),
          lienHauteur: Math.round(lien.height),
          entete: Math.round(document.querySelector('.map-header').getBoundingClientRect().height),
          bouton: Math.round(btn.getBoundingClientRect().width),
          deborde: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        };
      }, libelle);

      const reference = await mesurer(null);

      for (const libelle of ['Préparer', 'Prête', 'Repréparer', 'Annuler', '100 %', 'Espace plein', 'Échec']) {
        const m = await mesurer(libelle);
        assert.equal(m.lienLargeur, reference.lienLargeur,
          `« ${libelle} » rétrécit le lien de retour (${m.lienLargeur}px au lieu de ${reference.lienLargeur})`);
        assert.ok(m.lienHauteur < 24,
          `« ${libelle} » fait passer le lien de retour sur deux lignes (${m.lienHauteur}px)`);
        assert.equal(m.entete, reference.entete,
          `« ${libelle} » change la hauteur de l'en-tête (${m.entete}px)`);
        assert.equal(m.deborde, false, `« ${libelle} » provoque un débordement horizontal`);
      }

      // Le passage « action faite » doit RÉTRÉCIR le bouton, jamais
      // l'élargir : c'est ce qui rend le défaut d'origine impossible.
      const action = (await mesurer('Préparer')).bouton;
      const faite = (await mesurer('Prête')).bouton;
      assert.ok(faite <= action,
        `Le libellé de l'état préparé (${faite}px) doit tenir dans celui de l'action (${action}px)`);
    } finally {
      await contexte.close();
    }
  });
});

// Le test ci-dessus tourne à 390px, et à cette largeur il avait cessé de
// mordre : retirer flex-shrink ET white-space de .map-header a le laissait
// passer. Le titre absorbe désormais la pression par son ellipsis
// (min-width: 0), si bien que le lien n'est plus jamais comprimé — à 390px.
// Mesuré : le défaut d'origine réapparaît à 320px, où il fait tomber le lien
// sur deux lignes (63x32). C'est une largeur réelle (iPhone SE, petits
// Android), et c'est là que la protection compte encore.
describe('En-tête sur écran étroit', () => {
  test('à 320px, le lien de retour ne se comprime pas', { timeout: 90000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur, { viewport: { width: 320, height: 800 } });
    try {
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.btn-preparer', { timeout: 20000 });

      // « Espace plein » est le libellé le plus large que le bouton puisse
      // prendre (113px) : c'est le pire cas réel pour l'en-tête.
      const m = await page.evaluate(() => {
        document.querySelector('.btn-preparer').textContent = 'Espace plein';
        const a = document.querySelector('.map-header a').getBoundingClientRect();
        return { w: Math.round(a.width), h: Math.round(a.height),
                 deborde: document.documentElement.scrollWidth > document.documentElement.clientWidth };
      });
      assert.ok(m.h < 24,
        `À 320px, « Espace plein » fait passer le lien de retour sur deux lignes (${m.w}x${m.h}) — ` +
        'flex-shrink: 0 et white-space: nowrap sur .map-header a sont-ils toujours là ?');
      assert.equal(m.deborde, false, 'Débordement horizontal à 320px');
    } finally {
      await contexte.close();
    }
  });
});

describe('Cibles tactiles', () => {
  // Règle du dépôt (docs/regles.md) : 44px sur pointeur grossier. On mesure la zone qui
  // répond au doigt (elementFromPoint, du centre vers les bords), pas la boîte :
  // plusieurs cibles s'étendent par pseudo-élément sans changer la mise en page.
  // Mesure au pixel entier : une zone de 44px sort à 43 ou 44.
  // Exceptions documentées dans assets/css/ (WCAG 2.5.8) : étiquettes de
  // sites et de secteurs, champ de recherche et « Voir ».
  const MIN = 43;
  const zone = (page, sel) => page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const dans = (x, y) => { const t = document.elementFromPoint(x, y); return !!t && (t === el || el.contains(t)); };
    const etendre = (dx, dy) => { let n = 0; while (n < 60 && dans(cx + dx * (n + 1), cy + dy * (n + 1))) n++; return n; };
    return { l: etendre(1, 0) + etendre(-1, 0) + 1, h: etendre(0, 1) + etendre(0, -1) + 1 };
  }, sel);

  test('la carte et la fiche respectent 44px au doigt', { timeout: 90000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur, {
      viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
    });
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);

      const trop = [];
      const verifier = async (sels, optionnels = []) => {
        for (const sel of [...sels, ...optionnels]) {
          const z = await zone(page, sel);
          if (!z) {
            if (sels.includes(sel)) trop.push(`${sel} : introuvable`);
            continue;
          }
          if (z.h < MIN || z.l < MIN) trop.push(`${sel} : ${z.l}x${z.h}`);
        }
      };
      await verifier(
        ['.map-header a', '.btn-preparer', '.maplibregl-ctrl-zoom-in', '.maplibregl-ctrl-zoom-out',
          '.maplibregl-ctrl-compass', '.btn-tout-voir', '.maplibregl-ctrl-attrib-button'],
        ['.btn-epuree']
      );

      await ouvrirFalaise(page, REPERES.lesRoches);
      await verifier(['.popup .poignee-fiche', '.maplibregl-popup-close-button', '.popup .parking-ligne',
        '.popup a.btn-primary', '.popup .gps-copie']);

      assert.deepEqual(trop, [], 'Cibles sous 44px sur pointeur grossier');
    } finally {
      await contexte.close();
    }
  });
});

// Un 2e tap sur le cercle dont la fiche est déjà ouverte fermait la fiche puis la
// rouvrait : le padding repassait à zéro, la carte sautait d'une centaine de
// pixels puis revenait au cadrage de la fiche. Le secteur doit rester où il est.
describe('Fiche mobile : 2e tap sur le même secteur', () => {
  test('la carte ne bouge pas', { timeout: 90000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur,
      { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);
      await ouvrirFalaise(page, REPERES.laTour);
      await page.waitForTimeout(1500);

      const ecart = await page.evaluate(async (coord) => {
        const carte = window.__carteTest;
        const avant = carte.project(coord);
        const hauteurs = [];
        let suivre = true;
        const echantillonner = () => { hauteurs.push(carte.project(coord).y); if (suivre) requestAnimationFrame(echantillonner); };
        echantillonner();

        // 2e tap : le cercle est à l'écran, sous le doigt.
        const canvas = carte.getCanvas();
        const cadre = canvas.getBoundingClientRect();
        const commun = { bubbles: true, clientX: cadre.left + avant.x, clientY: cadre.top + avant.y, button: 0 };
        for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
          canvas.dispatchEvent(new MouseEvent(type, commun));
        }
        await new Promise((r) => setTimeout(r, 1000));
        suivre = false;
        return {
          ouverte: Boolean(document.querySelector('.maplibregl-popup .popup')),
          deplacement: Math.max(...hauteurs.map((y) => Math.abs(y - avant.y))),
        };
      }, REPERES.laTour.coord);

      assert.equal(ecart.ouverte, true, 'la fiche doit rester ouverte');
      assert.ok(ecart.deplacement <= 2,
        `le secteur a bougé de ${ecart.deplacement.toFixed(0)} px à l'écran pendant le 2e tap`);
    } finally {
      await contexte.close();
    }
  });
});

// Tap sur le secteur voisin pendant qu'une fiche est ouverte : la carte glisse
// vers lui. Elle sautait d'abord dans la mauvaise direction (le padding de la
// fiche précédente était remis à zéro d'un coup), puis revenait.
describe('Fiche mobile : tap sur un secteur voisin', () => {
  test("le voisin ne fait pas d'aller-retour, et ne bouge pas s'il est déjà visible", { timeout: 90000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur,
      { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);
      await ouvrirFalaise(page, REPERES.laTour);
      await page.waitForTimeout(1500);

      const r = await page.evaluate(async (coord) => {
        const carte = window.__carteTest;
        const pa = carte.project(coord);
        const largeur = carte.getCanvas().clientWidth;
        const hauteur = carte.getCanvas().clientHeight;
        // Le cercle visible le plus proche, hors celui de la fiche ouverte.
        const voisin = carte.queryRenderedFeatures([[0, 0], [largeur, hauteur]], { layers: ['falaises'] })
          .map((f) => ({ c: f.geometry.coordinates, d: Math.hypot(carte.project(f.geometry.coordinates).x - pa.x, carte.project(f.geometry.coordinates).y - pa.y) }))
          .filter((o) => o.d > 8)
          .sort((a, b) => a.d - b.d)[0];
        if (!voisin) return null;
        const depart = carte.project(voisin.c);
        const ys = [];
        let suivre = true;
        const echantillonner = () => { ys.push(carte.project(voisin.c).y); if (suivre) requestAnimationFrame(echantillonner); };
        echantillonner();
        const canvas = carte.getCanvas();
        const cadre = canvas.getBoundingClientRect();
        const commun = { bubbles: true, clientX: cadre.left + depart.x, clientY: cadre.top + depart.y, button: 0 };
        for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
          canvas.dispatchEvent(new MouseEvent(type, commun));
        }
        await new Promise((res) => setTimeout(res, 1200));
        suivre = false;
        // Partie de l'écran que la fiche laisse libre (la feuille occupe le bas).
        const libre = hauteur - carte.getPadding().bottom - 24;
        return {
          depart: depart.y, arrivee: ys[ys.length - 1], min: Math.min(...ys), max: Math.max(...ys),
          dejaVisible: depart.y >= 24 && depart.y <= libre,
        };
      }, REPERES.laTour.coord);

      assert.ok(r, 'aucun secteur voisin visible à zoom 16 autour de La Tour');
      // Le trajet reste entre le départ et l'arrivée, à 3 px près : pas de saut au-delà.
      const bas = Math.min(r.depart, r.arrivee) - 3;
      const haut = Math.max(r.depart, r.arrivee) + 3;
      assert.ok(r.min >= bas && r.max <= haut,
        `le voisin va de ${r.depart.toFixed(0)} à ${r.arrivee.toFixed(0)} px mais passe par ${r.min.toFixed(0)}-${r.max.toFixed(0)} px`);
      // Un voisin déjà visible au-dessus de la feuille n'a aucune raison de bouger.
      if (r.dejaVisible) {
        assert.ok(Math.abs(r.arrivee - r.depart) <= 3,
          `le voisin était déjà visible (${r.depart.toFixed(0)} px) mais la carte l'a déplacé à ${r.arrivee.toFixed(0)} px`);
      }
    } finally {
      await contexte.close();
    }
  });
});

// Lien de soutien Ko-fi au pied des pages de prose : le bouton s'affiche (image
// servie par le site), fait 44 px de haut au doigt, et le clic ouvre ko-fi.com
// dans un nouvel onglet sans lien vers la page d'origine (noopener). La requête
// vers ko-fi.com est interceptée : le test ne sort pas du site.
describe('Pied de page : lien Ko-fi', () => {
  for (const chemin of ['/index.html', '/sources.html', '/mentions-legales.html']) {
    test(`${chemin} : le bouton s'affiche et s'ouvre dans un nouvel onglet`, { timeout: 60000 }, async () => {
      const { contexte, page } = await nouveauContexte(navigateur,
        { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
      try {
        await contexte.route('https://ko-fi.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: 'ko-fi' }));
        await page.goto(serveur.base + chemin, { waitUntil: 'networkidle' });
        const lien = page.locator('.soutien a');
        await lien.scrollIntoViewIfNeeded();
        const m = await page.evaluate(() => {
          const img = document.querySelector('.soutien img');
          const b = document.querySelector('.soutien a').getBoundingClientRect();
          return { charge: img.complete && img.naturalWidth > 0, alt: img.alt, w: b.width, h: b.height, debord: document.documentElement.scrollWidth > document.documentElement.clientWidth };
        });
        assert.equal(m.charge, true, `${chemin} : image du bouton non chargée`);
        assert.ok(m.alt.length > 0, 'alt manquant');
        assert.ok(m.h >= 44 && m.w >= 44, `${chemin} : cible ${m.w}x${m.h}, attendu au moins 44 px`);
        assert.equal(m.debord, false, `${chemin} : débordement horizontal`);

        const [nouvelOnglet] = await Promise.all([contexte.waitForEvent('page'), lien.click()]);
        await nouvelOnglet.waitForLoadState('domcontentloaded');
        assert.equal(nouvelOnglet.url(), 'https://ko-fi.com/bellice');
        assert.equal(await nouvelOnglet.evaluate(() => window.opener), null, 'window.opener doit être nul (noopener)');
      } finally {
        await contexte.close();
      }
    });
  }
});

// Panneau Filtres mobile : le bouton qui ramène à la carte dit ce qu'on y verra
// (« Voir N secteurs »), à jour à chaque filtre, et redevient « Carte » au retour.
describe('Panneau Filtres : bouton « Voir N secteurs »', () => {
  test('le libellé suit les filtres et le clic ramène à la carte', { timeout: 90000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur,
      { viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true });
    try {
      await page.goto(serveur.base + '/lieux/cassis-ciotat/index.html', { waitUntil: 'networkidle' });
      await page.waitForTimeout(1500);
      const bouton = page.locator('#btn-vue-carte');
      assert.equal((await bouton.textContent()).trim(), 'Carte');

      await page.click('#btn-vue-filtres');
      const total = Number((/(\d+)/.exec(await page.locator('#legende-resultat').textContent()) || [])[1]);
      assert.ok(total > 1, 'le résumé du panneau doit donner un nombre de secteurs');
      assert.equal((await bouton.textContent()).trim(), `Voir ${total} secteurs`);

      await page.getByText('Trad', { exact: true }).click();
      const filtre = Number((/(\d+)/.exec(await page.locator('#legende-resultat').textContent()) || [])[1]);
      assert.ok(filtre < total, 'le filtre Trad doit réduire le nombre de secteurs');
      assert.equal((await bouton.textContent()).trim(), `Voir ${filtre} secteur${filtre === 1 ? '' : 's'}`);

      await bouton.click();
      assert.equal(await page.evaluate(() => document.body.classList.contains('mode-filtres')), false);
      assert.equal((await bouton.textContent()).trim(), 'Carte');
    } finally {
      await contexte.close();
    }
  });
});
