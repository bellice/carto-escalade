// parcours.test.js — parcours réels dans un navigateur.
//
// Complète statique.test.js : ici on vérifie ce qui ne se lit pas dans les
// fichiers — que la carte démarre, que les fiches s'ouvrent, et surtout que
// le site se comporte correctement quand le réseau lâche.
//
// Nécessite une connexion : le style du fond de carte vient d'OpenFreeMap.
// Voir tests/LISEZMOI.md.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

import { slugFalaise } from '../assets/js/donnees.js';
import { demarrerServeur } from './serveur.js';
import {
  REPERES, CHEMIN_SORTIE, trouverLieux,
  exposerCarte, attendreCarte, ouvrirFalaise, nouveauContexte,
} from './aide-carte.js';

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

// Les parcours détaillés du reste du fichier se jouent sur la Drôme, dont les
// REPERES sont des falaises précises. Ici, un seul test par lieu : la carte
// s'ouvre-t-elle ? C'est ce qui manquerait le jour où un lieu est ajouté — sa
// page dupliquée peut très bien pointer sur le mauvais data.geojson ou avoir
// perdu une directive CSP, et rien d'autre dans la suite ne le verrait.
describe('Chaque lieu publié démarre', () => {
  for (const lieu of LIEUX) {
    test(`${lieu} : la carte s'ouvre et peint ses falaises`, { timeout: 90000 }, async () => {
      const { contexte, page, erreurs, violationsCsp } = await nouveauContexte(navigateur);
      try {
        await exposerCarte(page);
        await page.goto(`${serveur.base}/${lieu}/index.html`, { waitUntil: 'domcontentloaded' });
        await attendreCarte(page);

        const etat = await page.evaluate(() => ({
          style: window.__carteTest.isStyleLoaded(),
          falaises: window.__carteTest.queryRenderedFeatures({ layers: ['falaises'] }).length,
        }));
        assert.equal(etat.style, true, `${lieu} : le style du fond n'est pas chargé (CSP ? réseau ?)`);
        assert.ok(etat.falaises > 0, `${lieu} : aucune falaise peinte — data.geojson bien rattaché ?`);
        assert.deepEqual(violationsCsp, [], `${lieu} : violations CSP`);
        assert.deepEqual(erreurs, [], `${lieu} : erreurs JavaScript`);
      } finally {
        await contexte.close();
      }
    });
  }
});

describe('Démarrage', () => {
  test('la carte se charge sans erreur ni violation CSP', { timeout: 90000 }, async () => {
    const { contexte, page, erreurs, violationsCsp } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);

      // Régression possible : une directive CSP trop stricte bloque le worker
      // MapLibre et laisse la carte vide, SANS violation visible dans la page.
      // D'où la vérification directe de l'état du style plutôt que la seule
      // absence d'erreurs.
      const styleCharge = await page.evaluate(() => window.__carteTest.isStyleLoaded());
      assert.equal(styleCharge, true, 'Le style du fond n\'est pas chargé (CSP ? réseau ?)');

      const nbFalaises = await page.evaluate(
        () => window.__carteTest.queryRenderedFeatures({ layers: ['falaises'] }).length
      );
      assert.ok(nbFalaises > 0, 'Aucune falaise peinte sur la carte');

      assert.deepEqual(violationsCsp, [], 'Violations CSP détectées');
      assert.deepEqual(erreurs, [], 'Erreurs JavaScript détectées');
    } finally {
      await contexte.close();
    }
  });

  // Régression réelle : une reconstruction de la base vide le cache des temps
  // de trajet, trajet_gite_min repasse à null, et ce curseur disparaît de
  // l'interface sans le moindre message. statique.test.js couvre la donnée ;
  // ici on couvre le fait qu'elle atteint bien l'écran.
  test('le curseur « trajet depuis le gîte » est proposé', { timeout: 90000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);

      const filtre = await page.evaluate(() => {
        const bloc = document.getElementById('legende-temps');
        const curseur = document.getElementById('filtre-temps');
        return {
          visible: bloc ? !bloc.hidden : false,
          min: curseur?.min,
          max: curseur?.max,
        };
      });
      assert.equal(filtre.visible, true,
        'Curseur absent : trajet_gite_min probablement null (relancer refresh_trajet_gite.py)');
      assert.ok(Number(filtre.max) > Number(filtre.min), 'Bornes du curseur incohérentes');
    } finally {
      await contexte.close();
    }
  });
});

// Le curseur promet un choix : chacune de ses positions doit laisser au moins
// une falaise. Défaut mesuré sur les DEUX lieux avant correction — la borne
// basse était un Math.floor, donc « ≤ 5 min » alors que la falaise la plus
// proche est à 8 : un cran de tête qui vidait la carte. Pire à Pen-Hir, dont
// les parkings sont à 4 et 5 min du gîte : le curseur n'avait que deux
// positions, dont une qui masquait les 49 falaises.
describe('Filtre « depuis le gîte »', () => {
  for (const lieu of LIEUX) {
    test(`${lieu} : aucune position du curseur ne vide la carte`, { timeout: 90000 }, async () => {
      const { contexte, page } = await nouveauContexte(navigateur);
      try {
        await exposerCarte(page);
        await page.goto(`${serveur.base}/${lieu}/index.html`, { waitUntil: 'domcontentloaded' });
        await attendreCarte(page);

        const r = await page.evaluate(async () => {
          const sl = document.getElementById('filtre-temps');
          const bloc = document.getElementById('legende-temps');
          // Masqué : soit aucun gîte, soit tous les trajets dans le même cran
          // — dans les deux cas il n'y a pas de choix à offrir, c'est correct.
          if (!sl || !bloc || bloc.hidden) return { masque: true };
          const compte = () => window.__carteTest.queryRenderedFeatures({ layers: ['falaises'] }).length;
          const vides = [];
          for (let v = Number(sl.min); v <= Number(sl.max); v += Number(sl.step)) {
            sl.value = String(v);
            sl.dispatchEvent(new Event('input', { bubbles: true }));
            await new Promise((res) => setTimeout(res, 110));
            if (compte() === 0) vides.push(v);
          }
          return { masque: false, min: sl.min, max: sl.max, vides };
        });

        if (r.masque) return;
        assert.deepEqual(r.vides, [],
          `${lieu} : position(s) ${r.vides.join(', ')} min du curseur (${r.min}-${r.max}) ` +
          "ne laissent aucune falaise — un cran qui vide la carte n'offre aucun choix.");
      } finally {
        await contexte.close();
      }
    });
  }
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
        await page.goto(`${serveur.base}/${lieu}/index.html`, { waitUntil: 'domcontentloaded' });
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
  const PAGES = ['/index.html', '/404.html', ...LIEUX.map((l) => `/${l}/index.html`)];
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
          await page.goto(`${serveur.base}/${lieu}/index.html`, { waitUntil: 'domcontentloaded' });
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

// Un point de la carte est un couple site+secteur, pas une falaise : 111 points
// pour 37 noms de falaise en Drôme, 60 pour 10 en Bretagne. La légende annonçait
// « Falaises », faux d'un facteur 3 à 6 — même erreur que le « 111 falaises »
// corrigé sur l'accueil.
// Test NAVIGATEUR et non statique : construireLegendeFalaises (symboles.js)
// réécrit ce bloc à chaque changement de mode. Corriger le libellé dans le HTML
// des pages ne changeait rien — piège vérifié en le faisant.
// Code partagé par tous les lieux (symboles.js) : la Drôme suffit.
describe('Vocabulaire de la légende', () => {
  for (const lieu of ['vallee-drome-diois']) {
    test(`${lieu} : la légende dit « Secteurs », dans tous les modes`, { timeout: 90000 }, async () => {
      const { contexte, page } = await nouveauContexte(navigateur, { viewport: { width: 390, height: 844 } });
      try {
        await exposerCarte(page);
        await page.goto(`${serveur.base}/${lieu}/index.html`, { waitUntil: 'domcontentloaded' });
        await attendreCarte(page);
        await page.waitForTimeout(700);

        const fautifs = await page.evaluate(async () => {
          const cleTexte = () => document.querySelector('#cle-falaises-zone .cle')?.textContent.trim() || '';
          const mauvais = [];
          // "Type de voie" : choix Tous / Couenne / Grande voie — .click() déclenche
          // le même écouteur qu'un vrai clic, peu importe que le panneau
          // Filtres soit visuellement actif ou non sur ce viewport mobile.
          for (const case_ of document.querySelectorAll('#legende-type-voie input')) {
            case_.click();
            await new Promise((r) => setTimeout(r, 200));
            const texte = cleTexte();
            if (!/secteur/i.test(texte)) mauvais.push(`${case_.dataset.typeVoie} → « ${texte} »`);
          }
          // "Cotation des voies" : filtre indépendant réglé par ses deux
          // bornes (voir appliquerFiltreCotation, carte.js) — absent si cette
          // sortie n'a aucune cotation exploitable (voir preparerFourchette,
          // qui retire #legende-cotation entier). Y toucher ne doit pas casser
          // la clé de légende (toujours « Secteurs »).
          const min = document.getElementById('cotation-min');
          if (min && min.options.length) {
            min.dispatchEvent(new Event('change', { bubbles: true }));
            await new Promise((r) => setTimeout(r, 200));
            const texte = cleTexte();
            if (!/secteur/i.test(texte)) mauvais.push(`cotation → « ${texte} »`);
          }
          return mauvais;
        });
        assert.deepEqual(fautifs, [],
          `${lieu} : la clé de légende ne parle pas de secteurs — ${fautifs.join(', ')}`);
      } finally {
        await contexte.close();
      }
    });
  }
});

// La colonne de hauteur change de LIBELLÉ selon le secteur, et c'est tout
// l'enjeu : « Hauteur 20 m » se lit en corde sur une couenne, « Paroi 130 m »
// ne se confond avec aucune longueur sur une grande voie. Le test statique
// couvre la règle ; celui-ci vérifie qu'elle atteint bien l'écran.
describe('Hauteur sur la fiche', () => {
  for (const [quoi, repere, attendu] of [
    ['couennes seules', REPERES.lesRoches, 'Hauteur'],
    ['grandes voies', REPERES.chironne, 'Paroi'],
  ]) {
    test(`${quoi} : la colonne s'intitule « ${attendu} »`, { timeout: 90000 }, async () => {
      const { contexte, page } = await nouveauContexte(navigateur, { viewport: { width: 390, height: 844 } });
      try {
        await exposerCarte(page);
        await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
        await attendreCarte(page);
        await ouvrirFalaise(page, repere);

        const r = await page.evaluate(() => {
          const bloc = document.querySelector('.popup .fiche-infos-cols');
          const cols = [...(bloc?.querySelectorAll('.col') || [])].map((e) => ({
            label: e.querySelector('.col-label')?.textContent,
            valeur: e.querySelector('.col-valeur')?.textContent,
          }));
          return {
            cols,
            // Quatre colonnes doivent tenir sans pousser la fiche à défiler
            // latéralement : mesuré à 390px, elles tiennent sur une ligne.
            deborde: bloc ? bloc.scrollWidth > bloc.clientWidth + 1 : false,
          };
        });

        const hauteur = r.cols.find((c) => c.label === 'Hauteur' || c.label === 'Paroi');
        assert.ok(hauteur, `${repere.nom} : aucune colonne de hauteur — le champ est-il exporté ?`);
        assert.equal(hauteur.label, attendu,
          `${repere.nom} : intitulé « ${hauteur.label} » au lieu de « ${attendu} ». ` +
          'Sur une grande voie, « Hauteur » laisserait croire à une longueur de corde.');
        assert.match(hauteur.valeur, /^\d+ m$/, `Valeur inattendue : « ${hauteur.valeur} »`);
        assert.equal(r.deborde, false, 'Les colonnes débordent horizontalement');
      } finally {
        await contexte.close();
      }
    });
  }
});

describe('Recherche', () => {
  // Régression : le retour d'appui du bouton « × » le déplaçait sous le
  // pointeur (transform écrasé), le clic ne l'atteignait jamais. Un vrai clic
  // souris (page.click) le détecte, pas un .click() JavaScript.
  test('la croix efface le champ, même après « Voir »', { timeout: 90000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);
      await page.fill('.recherche input', 'La Tour');
      await page.click('.btn-centrer');
      await page.waitForTimeout(1200);
      await page.click('.btn-effacer');
      assert.equal(await page.inputValue('.recherche input'), '');
      assert.equal(await page.evaluate(() => document.querySelector('.btn-effacer').hidden), true);
    } finally {
      await contexte.close();
    }
  });

  // Le champ ne cherchait que dans « nom · secteur » : taper « Saoû » ne
  // renvoyait RIEN, alors que 40 des 111 secteurs en dépendent et que c'est le
  // nom que tout le monde emploie. Le site s'appelle Saoû, la falaise porte un
  // autre nom — le terme le plus évident était le seul introuvable.
  test('trouve par site, par falaise et par secteur', { timeout: 90000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);
      // Vue large : toutes les falaises dans le viewport, sinon le comptage
      // mesurerait le cadrage plutôt que le filtre.
      await page.evaluate(() => window.__carteTest.jumpTo({ center: [5.35, 44.70], zoom: 8.5 }));
      await page.waitForTimeout(1200);

      const compter = async (terme) => {
        await page.fill('.recherche-champ input', terme);
        await page.waitForTimeout(700);
        return page.evaluate(() =>
          window.__carteTest.queryRenderedFeatures({ layers: ['falaises'] }).length);
      };

      const total = await compter('');
      assert.ok(total > 50, `Vue de départ trop restreinte (${total} secteurs)`);

      const parSite = await compter('Saoû');
      assert.ok(parSite > 1,
        `« Saoû » ne renvoie que ${parSite} secteur(s) : le SITE n'est pas cherchable — ` +
        'voir le champ "recherche" construit dans marqueurs.js.');
      assert.ok(parSite < total, '« Saoû » doit restreindre, pas tout garder');

      assert.ok(await compter('Grand Regardé') > 0, 'Recherche par nom de falaise cassée');
      assert.ok(await compter('Drayas') > 0, 'Recherche par nom de secteur cassée');
      assert.equal(await compter('zzzz'), 0, 'Un terme absent ne doit rien renvoyer');
    } finally {
      await contexte.close();
    }
  });
});

describe('Filtre par fourchette de cotation', () => {
  test('restreint les falaises et suit les bornes choisies', { timeout: 90000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);

      // "Cotation des voies" est une section à part entière, toujours
      // visible — plus un mode qu'il faudrait d'abord sélectionner dans un
      // menu déroulant (voir definirModeFigure, carte.js). Rien ne la
      // distingue visuellement tant qu'elle reste à l'échelle complète.
      const complet = await page.evaluate(() => ({
        visible: !document.getElementById('legende-cotation').hidden,
        crans: document.querySelectorAll('#cotation-min option').length,
        falaises: window.__carteTest.queryRenderedFeatures({ layers: ['falaises'] }).length,
      }));
      assert.equal(complet.visible, true, 'La fourchette de cotation doit être visible en permanence');
      assert.ok(complet.crans > 5,
        'Les listes doivent être peuplées avec les cotations réellement présentes');

      // "Type de voie" et "Cotation des voies" sont deux filtres indépendants
      // qui se cumulent (ils étaient mutuellement exclusifs avant). On active
      // "Grande voie" d'abord : resserrer la fourchette ensuite ne doit ni le
      // désélectionner ni cesser de filtrer.
      await page.check('#legende-type-voie [data-type-voie="gv"]');
      await page.waitForTimeout(400);
      const avecType = await page.evaluate(() =>
        window.__carteTest.queryRenderedFeatures({ layers: ['falaises'] }).length);

      // Fourchette resserrée : doit réduire encore. Sur ce jeu de données,
      // filtrer par PRÉSENCE laisserait ~100 falaises sur 107 ; c'est le
      // comptage par fourchette qui donne du signal.
      await page.selectOption('#cotation-min', { label: '4a' });
      await page.selectOption('#cotation-max', { label: '5c' });
      await page.waitForTimeout(600);

      const apresFourchette = await page.evaluate(() => ({
        falaises: window.__carteTest.queryRenderedFeatures({ layers: ['falaises'] }).length,
        // Le bouton "Type de voie" actif : resserrer la cotation ne doit pas
        // le lâcher (filtres combinables, voir appliquerFiltreCotation).
        typeVoieActif: document.querySelector('#legende-type-voie input:checked')?.dataset.typeVoie || null,
      }));
      assert.ok(apresFourchette.falaises < complet.falaises,
        `La fourchette doit masquer des falaises (${apresFourchette.falaises} vs ${complet.falaises})`);
      assert.ok(apresFourchette.falaises <= avecType,
        `La fourchette doit se cumuler avec "Grande voie", pas l'annuler (${apresFourchette.falaises} vs ${avecType})`);
      assert.equal(apresFourchette.typeVoieActif, 'gv',
        'Resserrer la cotation ne doit pas désactiver "Type de voie" (filtres combinables)');
      // Pas de compte affiché : les modes couenne/grande voie masquent eux
      // aussi sans annoncer de total — n'en afficher un que pour la fourchette
      // serait incohérent. Voir majFourchette (carte.js).
      assert.equal(await page.evaluate(() => Boolean(document.getElementById('cotation-resume'))), false,
        'Le résumé chiffré a été retiré par cohérence entre modes');

      // Bornes croisées : on corrige au lieu de refuser.
      await page.selectOption('#cotation-min', { label: '7a' });
      await page.waitForTimeout(600);
      const croise = await page.evaluate(() => ({
        min: Number(document.getElementById('cotation-min').value),
        max: Number(document.getElementById('cotation-max').value),
      }));
      assert.ok(croise.min <= croise.max,
        'Choisir un minimum supérieur au maximum doit pousser l\'autre borne, pas produire une plage vide');
    } finally {
      await contexte.close();
    }
  });

  test('la taille des cercles compte les voies de la fourchette, type de voie compris', { timeout: 90000 }, async () => {
    const geo = await (await fetch(`${serveur.base}/vallee-drome-diois/data.geojson`)).json();
    const secteurs = geo.features.map((f) => f.properties).filter((p) => p.categorie === 'falaise');
    const parCle = (p) => (p.secteur && p.secteur !== p.nom ? `${p.nom}::${p.secteur}` : p.nom);
    // Grandes voies cotées 6a à 6b, tous styles : somme écrite à la main, sans
    // passer par le code du site. "6a/C1" et "6b/A0" se lisent sur leur partie
    // française, "VI+" vaut 6a+.
    const EN_6A_6B = ['6a', '6a+', '6b', '6a/C1', '6b/A0', 'VI+'];
    const attendu = (p) => Object.values(p.cotations_par_type || {}).reduce((total, parType) =>
      total + EN_6A_6B.reduce((t, c) => t + (parType.gv?.[c] ?? 0), 0), 0);
    const concernes = secteurs.filter((p) => attendu(p) > 0);
    assert.ok(concernes.length > 0 && concernes.length < secteurs.length, 'jeu de données inadapté');

    const { contexte, page } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);
      await page.check('#legende-type-voie [data-type-voie="gv"]');
      await page.selectOption('#cotation-min', { label: '6a' });
      await page.selectOption('#cotation-max', { label: '6b' });
      await page.waitForTimeout(800);

      const etat = await page.evaluate(() => {
        const peintes = window.__carteTest.queryRenderedFeatures({ layers: ['falaises'] });
        return { valeurs: Object.fromEntries(peintes.map((f) => [f.properties.cle, f.properties.valeur])) };
      });
      assert.equal(Object.keys(etat.valeurs).length, concernes.length,
        'seuls les secteurs avec une grande voie en 6a-6b restent affichés');
      for (const p of concernes) {
        assert.equal(etat.valeurs[parCle(p)], attendu(p), `${p.nom} : taille = grandes voies en 6a-6b`);
      }
      // Les repères de taille de la légende n'existent qu'à fort zoom.
      await page.evaluate((co) => window.__carteTest.jumpTo({ center: co, zoom: 15 }), REPERES.lesRoches.coord);
      await page.waitForTimeout(800);
      const legende = await page.evaluate(() => document.getElementById('legende-falaises').textContent);
      const maxAttendu = Math.max(...concernes.map(attendu));
      assert.equal(Math.max(...legende.match(/\d+/g).map(Number)), maxAttendu, 'la légende suit le maximum de la sélection');
    } finally {
      await contexte.close();
    }
  });
});

// Itinéraire : le schéma geo: ouvre les applis de navigation sur Android mais
// ne fait rien sur iOS ; Apple Plans s'y ouvre par un lien https.
describe('Lien Itinéraire selon l\u2019appareil', () => {
  const cas = [
    { nom: 'iPhone', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1', attendu: /^https:\/\/maps\.apple\.com\/\?daddr=[\d.,-]+&dirflg=d&q=/ },
    { nom: 'Android', ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36', attendu: /^geo:[\d.,-]+\?q=/ },
  ];
  for (const { nom, ua, attendu } of cas) {
    test(`${nom} : lien d'itinéraire adapté`, { timeout: 90000 }, async () => {
      const contexte = await navigateur.newContext({
        userAgent: ua, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block',
      });
      const page = await contexte.newPage();
      try {
        await exposerCarte(page);
        await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
        await attendreCarte(page);
        await ouvrirFalaise(page, REPERES.laTour);
        const href = await page.evaluate(() => {
          const a = Array.from(document.querySelectorAll('.popup a.btn-primary')).find((e) => /Itinéraire/.test(e.textContent));
          return a?.getAttribute('href');
        });
        assert.match(href, attendu, `${nom} : href = ${href}`);
      } finally {
        await contexte.close();
      }
    });
  }
});

// Filtre « Pratique » (tous / sportive / trad / artif), au niveau du secteur,
// en CHOIX UNIQUE. Trois chiffres doivent tomber d'accord : ce que la couche
// native peint (source + condition posée par map.setFilter), le résumé « N
// secteurs affichés » (falaisesVisibles, le second calcul du même prédicat) et
// le décompte refait ici depuis data.geojson. La taille des cercles suit le
// nombre de voies de la pratique (et du type de voie, s'il est coché).
describe('Filtre « Pratique »', () => {
  const STYLES_DONNEES = { sportive: 'nb_voie_sportive', trad: 'nb_voie_trad', artificielle: 'nb_voie_artificielle' };

  async function secteursDuLieu(lieu) {
    const geo = await (await fetch(`${serveur.base}/${lieu}/data.geojson`)).json();
    return geo.features.map((f) => f.properties).filter((p) => p.categorie === 'falaise');
  }
  const attendus = (secteurs, pratique) => secteurs
    .filter((p) => pratique === 'tous' || p[STYLES_DONNEES[pratique]] > 0).length;

  // Ce que la carte montre, lu aux deux endroits : couche peinte (secteurs
  // distincts) et résumé texte.
  const lireEtat = (page) => page.evaluate(() => {
    const peintes = window.__carteTest.queryRenderedFeatures({ layers: ['falaises'] });
    return {
      peints: new Set(peintes.map((f) => f.properties.cle)).size,
      valeurs: Object.fromEntries(peintes.map((f) => [f.properties.cle, f.properties.valeur])),
      resume: Number((document.getElementById('legende-resultat').textContent.match(/\d+/) || [NaN])[0]),
      bouton: document.getElementById('btn-vue-filtres').textContent.trim(),
      reinitialiserGrise: document.getElementById('reinitialiser-filtres').disabled,
      coche: document.querySelector('#legende-style input:checked')?.dataset.style ?? null,
      note: document.querySelector('#legende-style + .legende-note')?.textContent || '',
      url: location.search,
    };
  });

  for (const lieu of LIEUX) {
    test(`${lieu} : choisir Trad réduit les secteurs, Tous les rend`, { timeout: 90000 }, async () => {
      const { contexte, page, erreurs } = await nouveauContexte(navigateur);
      try {
        const secteurs = await secteursDuLieu(lieu);
        await exposerCarte(page);
        await page.goto(`${serveur.base}/${lieu}/index.html`, { waitUntil: 'domcontentloaded' });
        await attendreCarte(page);

        const presents = Object.keys(STYLES_DONNEES).filter((s) => secteurs.some((p) => p[STYLES_DONNEES[s]] > 0));
        const masque = await page.evaluate(() => document.getElementById('legende-style').hidden);
        // Moins de deux pratiques dans la sortie (Cassis et La Ciotat, pas
        // encore saisi) : le contrôle n'a rien à proposer et reste caché.
        assert.equal(masque, presents.length < 2,
          `${lieu} : contrôle « Pratique » ${masque ? 'caché' : 'affiché'} alors que ${presents.length} pratique(s) existent dans les données`);
        if (masque) return;

        // « Tous », puis un choix par pratique présente dans ce lieu.
        const choix = await page.evaluate(() =>
          Array.from(document.querySelectorAll('#legende-style input[data-style]')).map((c) => c.dataset.style));
        assert.deepEqual(choix, ['tous', ...presents], `${lieu} : choix proposés ≠ pratiques présentes`);

        const total = secteurs.length;
        const repos = await lireEtat(page);
        assert.equal(repos.coche, 'tous', 'Tous est coché au départ');
        assert.equal(repos.resume, total, `${lieu} : résumé au repos`);
        assert.equal(repos.bouton, 'Filtres');
        assert.equal(repos.reinitialiserGrise, true);

        await page.check('#legende-style [data-style="trad"]');
        await page.waitForTimeout(500);
        const trad = await lireEtat(page);
        const nTrad = attendus(secteurs, 'trad');
        assert.ok(nTrad > 0 && nTrad < total, `${lieu} : jeu de données inadapté (${nTrad} trad sur ${total})`);
        assert.equal(trad.peints, nTrad, `${lieu} : la couche peint ${trad.peints} secteurs, ${nTrad} attendus avec Trad`);
        assert.equal(trad.resume, nTrad, `${lieu} : le résumé annonce ${trad.resume}, ${nTrad} attendus (les deux prédicats ont divergé)`);
        assert.equal(trad.bouton, 'Filtres · 1');
        assert.equal(trad.reinitialiserGrise, false);
        assert.match(trad.url, /pratique=trad/, `${lieu} : ?pratique= absent de l'URL`);
        assert.equal(trad.note, '', `${lieu} : le filtre ne doit plus poser de note`);

        // Choix unique : un autre choix remplace le premier, il ne s'y ajoute pas.
        if (presents.includes('artificielle')) {
          await page.check('#legende-style [data-style="artificielle"]');
          await page.waitForTimeout(500);
          const artif = await lireEtat(page);
          const nArtif = attendus(secteurs, 'artificielle');
          assert.equal(artif.coche, 'artificielle');
          assert.equal(artif.peints, nArtif, `${lieu} : Artif, couche`);
          assert.equal(artif.resume, nArtif, `${lieu} : Artif, résumé`);
          assert.equal(artif.bouton, 'Filtres · 1');
          assert.match(artif.url, /pratique=artif/);
        }

        await page.check('#legende-style [data-style="tous"]');
        await page.waitForTimeout(500);
        const fin = await lireEtat(page);
        assert.equal(fin.peints, total, `${lieu} : « Tous » ne rend pas tous les secteurs`);
        assert.equal(fin.resume, total);
        assert.equal(fin.bouton, 'Filtres');
        assert.equal(fin.reinitialiserGrise, true);
        assert.doesNotMatch(fin.url, /pratique=/, `${lieu} : ?pratique= reste dans l'URL`);
        assert.deepEqual(erreurs, [], `${lieu} : erreurs JavaScript`);
      } finally {
        await contexte.close();
      }
    });
  }

  test('la taille des cercles suit la pratique, et le type de voie s\u2019y combine', { timeout: 90000 }, async () => {
    const secteurs = await secteursDuLieu('vallee-drome-diois');
    const { contexte, page } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);
      const parCle = (p) => (p.secteur && p.secteur !== p.nom ? `${p.nom}::${p.secteur}` : p.nom);

      // Tous : la valeur est le total des voies.
      const repos = await lireEtat(page);
      for (const p of secteurs) {
        if (p.nb_voie_total) assert.equal(repos.valeurs[parCle(p)], p.nb_voie_total, `${p.nom} : valeur au repos`);
      }

      // Trad : la valeur est le nombre de voies trad, pas le total.
      await page.check('#legende-style [data-style="trad"]');
      await page.waitForTimeout(600);
      const trad = await lireEtat(page);
      for (const p of secteurs.filter((q) => q.nb_voie_trad > 0)) {
        assert.equal(trad.valeurs[parCle(p)], p.nb_voie_trad, `${p.nom} : la taille doit suivre les voies trad`);
      }

      // Trad + Grande voie : les voies qui sont les deux à la fois.
      await page.check('#legende-type-voie [data-type-voie="gv"]');
      await page.waitForTimeout(600);
      const croise = await lireEtat(page);
      const attenduCroise = secteurs.filter((q) => q.nb_par_type?.trad?.gv > 0);
      assert.ok(attenduCroise.length > 0, 'jeu de données inadapté pour le croisement');
      assert.equal(croise.peints, attenduCroise.length, 'secteurs avec au moins une voie trad en grande voie');
      assert.equal(croise.resume, attenduCroise.length);
      for (const p of attenduCroise) {
        assert.equal(croise.valeurs[parCle(p)], p.nb_par_type.trad.gv, `${p.nom} : trad en grande voie`);
      }
    } finally {
      await contexte.close();
    }
  });

  test('« Réinitialiser » remet Pratique sur Tous et vide l\u2019URL', { timeout: 90000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);
      const total = (await secteursDuLieu('vallee-drome-diois')).length;

      await page.check('#legende-style [data-style="artificielle"]');
      await page.waitForTimeout(500);
      const avant = await lireEtat(page);
      assert.ok(avant.resume < total, 'Artif doit réduire les secteurs');
      assert.equal(avant.note, '');

      await page.click('#reinitialiser-filtres');
      await page.waitForTimeout(500);
      const apres = await lireEtat(page);
      assert.equal(apres.resume, total);
      assert.equal(apres.peints, total);
      assert.equal(apres.coche, 'tous');
      assert.doesNotMatch(apres.url, /pratique=/);
    } finally {
      await contexte.close();
    }
  });

  test('« Tout voir » ne touche pas au filtre Pratique', { timeout: 90000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);

      await page.check('#legende-style [data-style="trad"]');
      await page.waitForTimeout(400);
      const avant = (await lireEtat(page)).resume;
      await page.click('.btn-tout-voir');
      await page.waitForTimeout(800);
      const apres = await lireEtat(page);
      assert.equal(apres.resume, avant, '« Tout voir » a changé le nombre de secteurs filtrés');
      assert.equal(apres.coche, 'trad');
    } finally {
      await contexte.close();
    }
  });

  test('un lien ?pratique= présélectionne le choix, sauf avec ?falaise=', { timeout: 90000 }, async () => {
    const secteurs = await secteursDuLieu('vallee-drome-diois');
    const { contexte, page } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(`${serveur.base}${CHEMIN_SORTIE}?pratique=trad`, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);
      const etat = await lireEtat(page);
      assert.equal(etat.coche, 'trad');
      assert.equal(etat.resume, attendus(secteurs, 'trad'));
      assert.equal(etat.peints, attendus(secteurs, 'trad'), 'les cercles suivent le lien, pas seulement la liste');
      assert.equal(etat.bouton, 'Filtres · 1');

      // Avec ?falaise= : la fiche ouverte ne doit pas être masquée par le
      // filtre du même lien, donc ?pratique= est ignoré.
      const p2 = await contexte.newPage();
      await p2.goto(`${serveur.base}${CHEMIN_SORTIE}?falaise=${encodeURIComponent(REPERES.lesRoches.nom)}&pratique=artif`,
        { waitUntil: 'domcontentloaded' });
      await p2.waitForSelector('#legende-style', { state: 'attached' });
      await p2.waitForTimeout(2500);
      assert.equal(await p2.evaluate(() => document.querySelector('#legende-style input:checked')?.dataset.style), 'tous',
        '?pratique= appliqué malgré ?falaise=');
    } finally {
      await contexte.close();
    }
  });

  test('un lien ?pratique= s\u0027ouvre hors ligne', { timeout: 120000 }, async () => {
    // Le service worker replie une navigation sans réseau sur index.html du
    // même dossier : le paramètre ne doit pas faire manquer le cache.
    const { contexte, page } = await nouveauContexte(navigateur, { serviceWorkers: 'allow' });
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);
      // Attend que le service worker ait fini de pré-cacher la coquille.
      await page.evaluate(async () => {
        const reg = await navigator.serviceWorker.ready;
        await new Promise((ok) => {
          if (navigator.serviceWorker.controller) return ok();
          navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true });
          reg.active?.postMessage({ type: 'CLIENTS_CLAIM' });
          setTimeout(ok, 8000);
        });
      });
      await page.waitForTimeout(3000);

      await contexte.setOffline(true);
      const reponse = await page.goto(`${serveur.base}${CHEMIN_SORTIE}?pratique=trad`, { waitUntil: 'domcontentloaded' });
      assert.ok(reponse && reponse.ok(), 'la page avec ?pratique= ne se charge pas hors ligne');
      assert.equal(await page.evaluate(() => document.querySelectorAll('#legende-style').length), 1);
    } finally {
      await contexte.close();
    }
  });
});

// Filtre « Type de voie » : choix unique (Tous / Couenne / Grande voie). Un type
// restreint aux secteurs qui en ont, toutes pratiques confondues.
describe('Filtre « Type de voie »', () => {
  const lire = (page) => page.evaluate(() => ({
    peints: new Set(window.__carteTest.queryRenderedFeatures({ layers: ['falaises'] }).map((f) => f.properties.cle)).size,
    resume: Number((document.getElementById('legende-resultat').textContent.match(/\d+/) || [NaN])[0]),
    bouton: document.getElementById('btn-vue-filtres').textContent.trim(),
    couleur: window.__carteTest.getPaintProperty('falaises', 'circle-color'),
    coche: document.querySelector('#legende-type-voie input:checked')?.dataset.typeVoie ?? null,
  }));

  test('un type restreint, un autre le remplace, Tous rend tout', { timeout: 90000 }, async () => {
    const geo = await (await fetch(`${serveur.base}/vallee-drome-diois/data.geojson`)).json();
    const secteurs = geo.features.map((f) => f.properties).filter((p) => p.categorie === 'falaise');
    // Toutes pratiques confondues (nb_par_type), pas seulement les sportives.
    const duType = (p, type) => Object.values(p.nb_par_type || {}).some((t) => t[type] > 0);
    const nCouenne = secteurs.filter((p) => duType(p, 'couenne')).length;
    const nGv = secteurs.filter((p) => duType(p, 'gv')).length;
    const total = secteurs.length;
    assert.ok(nGv > 0 && nGv < total && nCouenne < total, 'jeu de données inadapté');

    const { contexte, page } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);

      const repos = await lire(page);
      assert.equal(repos.coche, 'aucun', 'Tous est coché au départ');
      assert.equal(repos.resume, total);
      assert.equal(repos.bouton, 'Filtres');

      await page.check('#legende-type-voie [data-type-voie="gv"]');
      await page.waitForTimeout(500);
      const gv = await lire(page);
      assert.equal(gv.peints, nGv, 'couche : secteurs avec grande voie');
      assert.equal(gv.resume, nGv, 'résumé : secteurs avec grande voie');
      assert.equal(gv.bouton, 'Filtres · 1');
      assert.notDeepEqual(gv.couleur, repos.couleur, 'la couleur suit le type choisi');

      // Choix unique : Couenne remplace Grande voie, il ne s'y ajoute pas.
      await page.check('#legende-type-voie [data-type-voie="couenne"]');
      await page.waitForTimeout(500);
      const couenne = await lire(page);
      assert.equal(couenne.coche, 'couenne');
      assert.equal(couenne.resume, nCouenne);
      assert.equal(couenne.peints, nCouenne);
      assert.equal(couenne.bouton, 'Filtres · 1');

      await page.check('#legende-type-voie [data-type-voie="aucun"]');
      await page.waitForTimeout(500);
      const tous = await lire(page);
      assert.equal(tous.resume, total, 'Tous rend les secteurs trad ou artif seuls aussi');
      assert.equal(tous.peints, total);
      assert.equal(tous.bouton, 'Filtres');
      assert.deepEqual(tous.couleur, repos.couleur);

      await page.check('#legende-type-voie [data-type-voie="gv"]');
      await page.waitForTimeout(400);
      await page.click('#reinitialiser-filtres');
      await page.waitForTimeout(500);
      const fin = await lire(page);
      assert.equal(fin.coche, 'aucun', 'Réinitialiser remet Type de voie sur Tous');
      assert.equal(fin.resume, total);
    } finally {
      await contexte.close();
    }
  });
});

// Bouton "Épurer" : désencombre les cercles sans changer de zoom (donc sans
// perdre les libellés de secteur). Indépendant de "Type de voie", pas un 4e
// bouton du même groupe — d'où le test de composition avec un mode actif
// ci-dessous.
// Code partagé par tous les lieux (carte.js) : la Drôme suffit.
describe('Bouton Épurer', () => {
  for (const lieu of ['vallee-drome-diois']) {
    test(`${lieu} : cercles uniformes, légende sans taille, filtre conservé`, { timeout: 90000 }, async () => {
      const { contexte, page } = await nouveauContexte(navigateur);
      try {
        await exposerCarte(page);
        await page.goto(`${serveur.base}/${lieu}/index.html`, { waitUntil: 'domcontentloaded' });
        await attendreCarte(page);

        // Les boutons Couenne/Grande voie se retirent tout seuls quand
        // aucune falaise n'a l'une ou l'autre donnée (voir carte.js,
        // auMoinsUneAvecType) — cas légitime d'un lieu publié avant la fin de
        // sa saisie (voir docs/contribuer.md, « Ajouter un lieu »). Rien à composer
        // avec Épurer dans ce cas, ce test n'a pas d'autre objet.
        const aTypeVoie = await page.evaluate(() => Boolean(document.querySelector('[data-type-voie="gv"]')));
        if (!aTypeVoie) return;

        // Un filtre actif (Grande voie) AVANT d'épurer : doit rester actif
        // après — les deux contrôles sont indépendants, pas mutuellement
        // exclusifs comme l'étaient les options d'un même sélecteur.
        await page.check('#legende-type-voie [data-type-voie="gv"]');
        await page.waitForTimeout(400);
        const avant = await page.evaluate(() =>
          window.__carteTest.queryRenderedFeatures({ layers: ['falaises'] }).length);

        await page.click('.btn-epuree');
        await page.waitForTimeout(600);

        const r = await page.evaluate(() => {
          const feats = window.__carteTest.queryRenderedFeatures({ layers: ['falaises'] });
          const rayons = new Set(feats.map((f) => f.properties.r));
          const conteneur = document.getElementById('legende-falaises');
          const bouton = document.querySelector('.btn-epuree');
          return {
            nbFalaises: feats.length,
            nbRayonsDistincts: rayons.size,
            aDesReperes: Boolean(conteneur.querySelector('.cercle-repere')),
            messageLegende: conteneur.textContent.trim(),
            arePressed: bouton.getAttribute('aria-pressed'),
            texteBouton: bouton.textContent.trim(),
          };
        });

        assert.ok(r.nbFalaises > 0, `${lieu} : aucune falaise rendue en vue épurée`);
        assert.equal(r.nbFalaises, avant,
          `${lieu} : épurer a changé le nombre de falaises filtrées par "Grande voie" (${avant} avant, ${r.nbFalaises} après)`);
        assert.equal(r.nbRayonsDistincts, 1,
          `${lieu} : les cercles n'ont pas tous le même rayon en vue épurée (${r.nbRayonsDistincts} valeurs)`);
        assert.equal(r.aDesReperes, false,
          `${lieu} : la légende affiche encore des cercles de référence en vue épurée`);
        // Message distinct de celui du zoom ("Zoomez pour...") : dézoomer ne
        // changerait rien tant que le bouton est enclenché, le dire serait faux.
        assert.match(r.messageLegende, /épurée/i,
          `${lieu} : le message de légende ne mentionne pas la vue épurée (« ${r.messageLegende} »)`);
        assert.equal(r.arePressed, 'true', `${lieu} : aria-pressed ne reflète pas l'état enclenché`);
        assert.equal(r.texteBouton, 'Proportionner',
          `${lieu} : le libellé du bouton ne propose pas l'action inverse une fois enclenché`);
      } finally {
        await contexte.close();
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
  // Règle de CLAUDE.md : 44px sur pointeur grossier. On mesure la zone qui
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

describe('Fiche falaise', () => {
  test('affiche les métadonnées, l\'histogramme et la référence topo', { timeout: 90000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);
      await ouvrirFalaise(page, REPERES.lesRoches);

      const fiche = await page.evaluate(() => ({
        titre: document.querySelector('.popup h3')?.textContent,
        colonnes: Array.from(document.querySelectorAll('.col-label')).map((e) => e.textContent),
        cases: document.querySelectorAll('.histo-case').length,
        groupes: Array.from(document.querySelectorAll('.fiche-groupe-titre')).map((e) => e.textContent),
        badgesPage: Array.from(document.querySelectorAll('.topo-page-badge')).map((e) => e.textContent),
        libelleAchat: document.querySelector('.topo-achat')?.textContent,
        aria: document.querySelector('.voies-histo')?.getAttribute('aria-label'),
      }));

      assert.equal(fiche.titre, 'Les Roches');
      // « Hauteur » s'intercale entre Grimpe et Roche : Les Roches n'a que des
      // couennes, d'où ce libellé plutôt que « Paroi » (voir colonneHauteur).
      // L'ORDRE compte et reste figé ici : Voies d'abord (le chiffre qui fait
      // choisir un site), puis le style, puis la hauteur, puis la roche.
      assert.deepEqual(fiche.colonnes, ['Voies', 'Grimpe', 'Hauteur', 'Roche']);
      assert.equal(fiche.cases, 44, 'Une case par voie sportive');
      assert.deepEqual(fiche.groupes, ['Accès', 'Topo papier', 'Pour aller plus loin']);
      assert.deepEqual(fiche.badgesPage, ['p. 34']);
      assert.equal(fiche.libelleAchat, 'Acheter ce topo',
        'Le libellé doit refléter le type de source (payant / brochure gratuite)');

      // Redondance textuelle exigée par WCAG 1.4.1 : la distinction
      // couenne / grande voie ne doit pas exister QUE dans la couleur.
      assert.match(fiche.aria, /couennes?/,
        'La répartition doit être énoncée dans le résumé accessible');
    } finally {
      await contexte.close();
    }
  });

  test('le détail des voies bascule entre tri cotation et tri position', { timeout: 90000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);
      await ouvrirFalaise(page, REPERES.laTour); // mixte couennes + grandes voies

      await page.click('.btn-voir-detail-voies');
      await page.waitForSelector('.detail-voies-liste', { timeout: 10000 });

      const cotation = await page.evaluate(() => ({
        // Scopé à .detail-voies-tri : .btn-tri-voies est aussi la classe des
        // boutons "Type de voie" de la légende (même grammaire visuelle,
        // voir assets/css/) — un querySelector non scopé risquerait de
        // retomber sur eux plutôt que sur le tri de CETTE fiche.
        actif: document.querySelector('.detail-voies-tri .btn-tri-voies.actif')?.dataset.tri,
        sousLignes: document.querySelectorAll('.detail-voie-longueur').length,
      }));
      assert.equal(cotation.actif, 'cotation', 'Le tri par cotation est le défaut');
      assert.equal(cotation.sousLignes, 0,
        'Le tri cotation ne doit pas éclater les grandes voies en longueurs');

      await page.click('.btn-tri-voies[data-tri="position"]');
      await page.waitForTimeout(300);

      const position = await page.evaluate(() => ({
        // Scopé à .detail-voies-tri : .btn-tri-voies est aussi la classe des
        // boutons "Type de voie" de la légende (même grammaire visuelle,
        // voir assets/css/) — un querySelector non scopé risquerait de
        // retomber sur eux plutôt que sur le tri de CETTE fiche.
        actif: document.querySelector('.detail-voies-tri .btn-tri-voies.actif')?.dataset.tri,
        sousLignes: document.querySelectorAll('.detail-voie-longueur').length,
      }));
      assert.equal(position.actif, 'position');
      assert.ok(position.sousLignes > 0,
        'Le tri position doit détailler les longueurs des grandes voies');

      await page.click('.btn-retour-fiche');
      await page.waitForTimeout(300);
      const retour = await page.evaluate(() => Boolean(document.querySelector('.voies-histo')));
      assert.equal(retour, true, 'Le retour doit ramener à l\'histogramme');
    } finally {
      await contexte.close();
    }
  });

  test('le détail des voies ne liste que les voies des filtres actifs', { timeout: 90000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);
      await ouvrirFalaise(page, REPERES.laTour); // mixte couennes + grandes voies

      await page.click('.btn-voir-detail-voies');
      await page.waitForSelector('.detail-voies-liste', { timeout: 10000 });
      const lire = () => page.evaluate(() => ({
        titre: document.querySelector('.detail-voies-titre')?.textContent,
        lignes: document.querySelectorAll('.detail-voies-liste .detail-voie:not(.detail-voie-entete-colonnes)').length,
        couennes: document.querySelectorAll('.detail-voies-liste .histo-swatch.couenne').length,
        gv: document.querySelectorAll('.detail-voies-liste .histo-swatch.gv').length,
      }));
      const toutes = await lire();
      assert.ok(toutes.couennes > 0 && toutes.gv > 0, 'jeu de données inadapté : La Tour doit être mixte');
      assert.match(toutes.titre, /^\d+ voies?$/, 'sans filtre, pas de « sur N »');

      // Le filtre change pendant que le détail est ouvert : la liste suit.
      await page.check('#legende-type-voie [data-type-voie="gv"]');
      await page.waitForTimeout(600);
      const gv = await lire();
      assert.equal(gv.couennes, 0);
      assert.equal(gv.gv, toutes.gv);
      // Les carrés ne marquent que les sportives : trad et artif en grande voie
      // s'ajoutent aux lignes sans carré.
      assert.equal(gv.titre, `${gv.lignes} voie${gv.lignes > 1 ? 's' : ''} sur ${toutes.lignes}`);
      assert.ok(gv.lignes >= gv.gv && gv.lignes < toutes.lignes);

      // Couenne : l'autre moitié.
      await page.check('#legende-type-voie [data-type-voie="couenne"]');
      await page.waitForTimeout(600);
      const couenne = await lire();
      assert.equal(couenne.gv, 0);
      assert.equal(couenne.couennes, toutes.couennes);

      // Retour à Tous : la liste complète revient.
      await page.check('#legende-type-voie [data-type-voie="aucun"]');
      await page.waitForTimeout(600);
      assert.deepEqual(await lire(), toutes);
    } finally {
      await contexte.close();
    }
  });
});

// Deux façons d'atteindre une falaise sans passer par le champ de recherche.
// Toutes deux sont dans le chemin de démarrage (carte.js, ouvrirLienProfond
// et ajouterLabelsDeSite) : elles s'exécutent une fois, au chargement, et un
// échec y est silencieux — la carte s'affiche normalement, simplement pas là
// où on l'attendait.
describe('Navigation directe', () => {
  // Le lien produit par « Partager » est la façon dont un secteur circule
  // dans le club. L'URL n'est pas fabriquée par le test : on relève celle que
  // le bouton transmet réellement à navigator.share (remplacé par un espion),
  // sinon on ne testerait que sa propre idée du format.
  test('un lien partagé rouvre la fiche de la bonne falaise', { timeout: 90000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur);
    let lien;
    let nomAttendu;
    let slugAttendu;
    try {
      await page.addInitScript(() => {
        navigator.share = (donnees) => { window.__lienPartage = donnees.url; return Promise.resolve(); };
      });
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);
      await ouvrirFalaise(page, REPERES.laTour);

      const partage = await page.evaluate(() => {
        const btn = document.querySelector('.popup .btn-partager');
        if (!btn) return null;
        btn.click();
        return { nom: document.querySelector('.popup h3')?.textContent, cle: btn.dataset.cle, url: window.__lienPartage };
      });
      assert.ok(partage, 'Pas de bouton « Partager » dans la fiche');
      assert.ok(partage.url, 'Le bouton « Partager » n’a rien transmis à navigator.share');
      const [nom, secteur] = partage.cle.split('::');
      slugAttendu = slugFalaise(nom, secteur);
      assert.equal(new URL(partage.url).searchParams.get('falaise'), slugAttendu,
        'Le lien partagé doit porter le slug, pas la clé nom::secteur');
      lien = new URL(partage.url).pathname + new URL(partage.url).search;
      nomAttendu = partage.nom;
    } finally {
      await contexte.close();
    }

    const { contexte: contexte2, page: page2, erreurs } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page2);
      await page2.goto(serveur.base + lien, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page2);
      await page2.waitForSelector('.popup h3', { timeout: 15000 });

      const titre = await page2.textContent('.popup h3');
      assert.equal(titre, nomAttendu, 'Le lien partagé n\'ouvre pas la bonne fiche');
      assert.deepEqual(erreurs, [], 'Erreurs JavaScript détectées');
    } finally {
      await contexte2.close();
    }
  });

  // Le nom de site est le seul repère qui cadre sur PLUSIEURS falaises d'un
  // coup ; rien d'autre dans la suite ne l'active.
  //
  // La caméra est délibérément envoyée AILLEURS entre la sélection du libellé
  // et le clic : sans ce détour, la première version de ce test passait
  // encore après suppression du fitBounds du gestionnaire — le site restait
  // dans le cadre de la vue d'ensemble, donc l'assertion ne mesurait rien.
  // Le clic reste possible hors écran, le marqueur MapLibre restant dans le
  // DOM quelle que soit la position de la caméra.
  test('cliquer un nom de site cadre sur toutes ses falaises', { timeout: 90000 }, async () => {
    const { contexte, page, erreurs } = await nouveauContexte(navigateur);

    // Les falaises d'un site donné sont-elles toutes dans le cadre courant ?
    const cadreContient = (nomSite) => page.evaluate(async (s) => {
      const geo = await (await fetch('data.geojson')).json();
      const bornes = window.__carteTest.getBounds();
      const points = geo.features
        .filter((f) => f.properties.categorie === 'falaise' && f.properties.site === s)
        .map((f) => f.geometry.coordinates);
      return { nb: points.length, toutes: points.every((c) => bornes.contains(c)), aucune: points.every((c) => !bornes.contains(c)) };
    }, nomSite);

    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);

      // Les noms de site disparaissent au-delà de ZOOM_LABELS_SECTEUR (15) :
      // c'est la vue d'ensemble qu'il faut pour en trouver un.
      await page.evaluate(() => window.__carteTest.jumpTo({ zoom: 11 }));
      await page.waitForTimeout(800);

      const site = await page.evaluate(() => {
        const el = Array.from(document.querySelectorAll('.label-site'))
          .find((e) => !e.classList.contains('masque') && e.offsetWidth > 0);
        return el ? el.textContent : null;
      });
      assert.ok(site, 'Aucun nom de site visible en vue d ensemble');

      // Détour : on se pose sur la falaise la plus éloignée du site visé.
      await page.evaluate(async (s) => {
        const geo = await (await fetch('data.geojson')).json();
        const falaises = geo.features.filter((f) => f.properties.categorie === 'falaise');
        const [lon0, lat0] = falaises.find((f) => f.properties.site === s).geometry.coordinates;
        const distance = (c) => (c[0] - lon0) ** 2 + (c[1] - lat0) ** 2;
        const loin = falaises.map((f) => f.geometry.coordinates).sort((a, b) => distance(b) - distance(a))[0];
        window.__carteTest.jumpTo({ center: loin, zoom: 14 });
      }, site);
      await page.waitForTimeout(600);

      const depart = await cadreContient(site);
      assert.ok(depart.nb > 0, `Site ${site} introuvable dans data.geojson`);
      assert.equal(depart.aucune, true, `Le détour n a pas sorti ${site} du cadre : le test ne mesurerait rien`);

      await page.evaluate((s) => {
        Array.from(document.querySelectorAll('.label-site')).find((e) => e.textContent === s).click();
      }, site);
      await page.waitForTimeout(1800); // fitBounds animé

      const arrivee = await cadreContient(site);
      assert.equal(arrivee.toutes, true,
        `Les ${depart.nb} falaises de ${site} ne sont pas revenues dans le cadre après le clic`);
      assert.deepEqual(erreurs, [], 'Erreurs JavaScript détectées');
    } finally {
      await contexte.close();
    }
  });

  // Un secteur affiche un point + cercle (couche native, jamais de marqueur
  // DOM) ET un nom en dessous dès ZOOM_LABELS_SECTEUR (15) : ce test vérifie
  // que cliquer CE nom ouvre la fiche de la falaise qu'il désigne, comme un
  // clic direct sur son cercle (voir ouvrirFalaise, appelé par les deux
  // chemins avec la même cle).
  test('cliquer le nom d’un secteur ouvre sa fiche', { timeout: 90000 }, async () => {
    const { contexte, page, erreurs } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);

      await page.evaluate((c) => window.__carteTest.jumpTo({ center: c, zoom: 16 }), REPERES.lesRoches.coord);
      await page.waitForTimeout(800);

      const trouve = await page.evaluate((nom) => {
        const el = Array.from(document.querySelectorAll('.label-secteur'))
          .find((e) => e.textContent === nom && !e.classList.contains('masque') && e.offsetWidth > 0);
        return el ? el.getAttribute('role') : null;
      }, REPERES.lesRoches.nom);
      assert.equal(trouve, 'button', `Étiquette « ${REPERES.lesRoches.nom} » introuvable, masquée, ou sans role=button`);

      await page.evaluate((nom) => {
        Array.from(document.querySelectorAll('.label-secteur')).find((e) => e.textContent === nom).click();
      }, REPERES.lesRoches.nom);
      await page.waitForSelector('.popup h3', { timeout: 10000 });
      const titre = await page.textContent('.popup h3');
      assert.equal(titre, REPERES.lesRoches.nom, 'Le clic sur le nom du secteur n’ouvre pas la bonne fiche');
      assert.deepEqual(erreurs, [], 'Erreurs JavaScript détectées');
    } finally {
      await contexte.close();
    }
  });

  // Sous ZOOM_LABELS_SECTEUR (15), les secteurs ne sont pas encore nommés
  // individuellement : cliquer un cercle zoome sur CE point précis (flyTo),
  // plutôt que d'ouvrir directement une fiche qu'on n'a pas vraiment choisie
  // parmi des cercles encore serrés, ou de cadrer sur tout le site (l'un des
  // deux menait à une animation désorientante sur un site étalé, la caméra
  // sautant loin du cercle cliqué — constaté en usage réel). Le seuil
  // franchi, un clic suivant au même endroit ouvre la fiche. La Tour
  // appartient à Saoû II (24 falaises, donc pas un cas trivial à une seule
  // falaise).
  test('cliquer un cercle sous ZOOM_LABELS_SECTEUR zoome sur ce point, puis ouvre sa fiche', { timeout: 90000 }, async () => {
    const { contexte, page, erreurs } = await nouveauContexte(navigateur);

    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);

      await page.evaluate((c) => window.__carteTest.jumpTo({ center: c, zoom: 14 }), REPERES.laTour.coord);
      await page.waitForTimeout(600);

      const cliquerLaTour = () => page.evaluate((c) => {
        const point = window.__carteTest.project(c);
        const boite = [[point.x - 12, point.y - 12], [point.x + 12, point.y + 12]];
        if (!window.__carteTest.queryRenderedFeatures(boite, { layers: ['falaises'] }).length) return false;
        const canvas = window.__carteTest.getCanvas();
        const cadre = canvas.getBoundingClientRect();
        const commun = { bubbles: true, clientX: cadre.left + point.x, clientY: cadre.top + point.y, button: 0 };
        for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
          canvas.dispatchEvent(new MouseEvent(type, commun));
        }
        return true;
      }, REPERES.laTour.coord);

      assert.ok(await cliquerLaTour(), 'La Tour introuvable au clic à zoom 14');
      await page.waitForTimeout(1800); // flyTo animé

      let popupOuverte = await page.evaluate(() => Boolean(document.querySelector('.popup')));
      assert.equal(popupOuverte, false, 'Une fiche s’est ouverte alors que le zoom était sous ZOOM_LABELS_SECTEUR');
      const zoomApres1erClic = await page.evaluate(() => window.__carteTest.getZoom());
      assert.ok(zoomApres1erClic >= 15, `Le clic n'a pas zoomé jusqu'à ZOOM_LABELS_SECTEUR (zoom=${zoomApres1erClic})`);
      const distance = await page.evaluate((c) => {
        const centre = window.__carteTest.getCenter();
        return Math.hypot(centre.lng - c[0], centre.lat - c[1]);
      }, REPERES.laTour.coord);
      assert.ok(distance < 0.01, `La caméra ne s'est pas centrée sur le point cliqué (écart=${distance})`);

      // Le seuil franchi, un clic suivant au même endroit ouvre la fiche.
      assert.ok(await cliquerLaTour(), 'La Tour introuvable au 2e clic');
      await page.waitForSelector('.popup h3', { timeout: 10000 });
      const titre = await page.textContent('.popup h3');
      assert.equal(titre, REPERES.laTour.nom, 'Le 2e clic n’ouvre pas la fiche de La Tour');
      assert.deepEqual(erreurs, [], 'Erreurs JavaScript détectées');
    } finally {
      await contexte.close();
    }
  });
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

// style-src n'autorise plus 'unsafe-inline' : un style="…" fabriqué par le JS est
// ignoré en silence (la légende proportionnelle passait de 18/30/52 px à 4 px sans
// aucune erreur visible). Ce parcours écoute securitypolicyviolation sur tout ce
// qu'un visiteur peut faire (légende, filtres, recherche, zooms, fiche, détail des
// voies, GPS, popups parking et gîte, bascule Carte/Filtres, poignée) et échoue à la
// première violation. Chaque étape lève une erreur si son élément manque : un
// parcours qui s'arrête en route ne prouverait rien.
describe('CSP : aucun style refusé sur un parcours complet', () => {
  const VUES = [
    ['bureau', {}],
    ['mobile', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
  ];

  for (const [vue, options] of VUES) {
    test(`aucune violation CSP (${vue})`, { timeout: 180000 }, async () => {
      const mobile = vue === 'mobile';
      const { contexte, page, violationsCsp } = await nouveauContexte(navigateur, { ...options, serviceWorkers: 'block' });
      try {
        await page.addInitScript(() => {
          window.__violationsCsp = [];
          document.addEventListener('securitypolicyviolation', (e) => {
            window.__violationsCsp.push(`${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`);
          });
        });
        await exposerCarte(page);
        await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
        await attendreCarte(page);

        if (mobile) {
          // Avant toute fiche : une fiche ouverte masque la bascule.
          await page.locator('#btn-vue-filtres').click();
          await page.locator('#btn-vue-carte').click();
        } else {
          await page.locator('.legende-toggle').click();
          await page.locator('.legende-toggle').click();
          await page.locator('.btn-epuree').click();
          await page.locator('.btn-epuree').click();
          for (const libelle of ['Couenne', 'Grande voie', 'Tous']) {
            await page.locator('#legende-type-voie label', { hasText: libelle }).first().click();
          }
          for (const libelle of ['Trad', 'Tous']) {
            await page.locator('#legende-style label', { hasText: libelle }).first().click();
          }
          const derniere = (await page.locator('#cotation-max option').count()) - 1;
          await page.locator('#cotation-min').selectOption({ index: 4 });
          await page.locator('#cotation-max').selectOption({ index: 12 });
          await page.locator('#cotation-min').selectOption({ index: 0 });
          await page.locator('#cotation-max').selectOption({ index: derniere });
          await page.locator('#legende-ensoleillement button, #legende-ensoleillement label').first().click();
          await page.evaluate(() => {
            const curseur = document.querySelector('#legende-temps input[type="range"]');
            curseur.value = curseur.min;
            curseur.dispatchEvent(new Event('input', { bubbles: true }));
          });
          await page.locator('.recherche-champ input').fill('Saoû');
          await page.keyboard.press('Enter');
          await page.waitForTimeout(800);
          // Remises à zéro : les filtres masqueraient la falaise ouverte plus bas.
          await page.locator('.btn-effacer').click();
          await page.locator('#reinitialiser-filtres').click();
        }

        // Au-delà du seuil de zoom, la légende remplace sa note par les cercles de repère.
        for (const zoom of [9, 12, 14, 16]) {
          await page.evaluate((z) => window.__carteTest.jumpTo({ zoom: z }), zoom);
          await page.waitForTimeout(500);
        }
        await ouvrirFalaise(page, REPERES.lesRoches);
        await page.locator('.btn-voir-detail-voies').first().click({ timeout: 8000 });
        await page.waitForSelector('.fiche-voies-detail', { timeout: 5000 });
        await page.locator('.btn-tri-voies[data-tri="position"]').click();
        await page.locator('.btn-retour-fiche').click();
        if (mobile) {
          await page.locator('.poignee-fiche').first().click();
          await page.waitForTimeout(400);
          await page.locator('.poignee-fiche').first().click();
        }
        // Le presse-papiers peut être refusé : ce qui compte ici, c'est le style, pas la copie.
        await page.locator('.gps-copie').first().click();
        await page.locator('.btn-partager').first().click();

        // Marqueurs focusables : Entrée ouvre la popup, quel que soit le cadrage.
        await page.evaluate((c) => window.__carteTest.jumpTo({ center: c, zoom: 16 }), REPERES.lesRoches.coord);
        await page.waitForTimeout(700);
        await page.locator('.marqueur-parking:not(.masque)').first().focus();
        await page.keyboard.press('Enter');
        await page.waitForSelector('.popup .cat-tag.parking', { timeout: 5000 });
        await page.locator('.marqueur-hebergement').first().focus();
        await page.keyboard.press('Enter');
        await page.waitForSelector('.popup .cat-tag.gite', { timeout: 5000 });
        await page.keyboard.press('Escape');

        const violations = await page.evaluate(() => window.__violationsCsp);
        assert.deepEqual([...violations, ...violationsCsp], [],
          `Violations CSP sur le parcours (${vue}) : un style="…" fabriqué par le JS est refusé, utiliser style.setProperty.`);

        // Un style refusé ne se voit pas : ici les cercles de la légende perdraient leur taille.
        const largeurs = await page.evaluate(() => [...document.querySelectorAll('.cercle-repere')]
          .map((e) => Number.parseFloat(getComputedStyle(e).width)));
        assert.ok(largeurs.length >= 2, 'les cercles de repère de la légende sont absents');
        assert.ok(largeurs.every((w, i) => w >= 14 && (i === 0 || w > largeurs[i - 1])),
          `Les cercles de repère doivent grandir (obtenu : ${largeurs.join(', ')} px) : leur taille n'est pas appliquée.`);
      } finally {
        await contexte.close();
      }
    });
  }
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
      assert.deepEqual([deplie.reduite, deplie.ariaExpanded, deplie.nom, deplie.texte], [false, 'true', 'Réduire la fiche', 'Réduire'], 'Fiche ouverte : dépliée');
      assert.ok(Math.abs(deplie.maxHauteur - Math.min(0.45 * deplie.hauteurFenetre, 380)) < 1, `plafond déplié attendu : min(45vh, 380px), obtenu ${deplie.maxHauteur}px`);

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
        assert.equal(e.nom, replie ? 'Agrandir la fiche' : 'Réduire la fiche', `${mode} : nom accessible`);
        assert.equal(e.texte, replie ? 'Agrandir' : 'Réduire', `${mode} : texte`);
        const attendu = replie ? Math.min(0.25 * e.hauteurFenetre, 220) : Math.min(0.45 * e.hauteurFenetre, 380);
        assert.ok(Math.abs(e.maxHauteur - attendu) < 1, `${mode} : plafond de hauteur attendu ${attendu}px, obtenu ${e.maxHauteur}px`);
        // Position : la feuille reste ancrée en bas, la poignée en haut de la feuille.
        assert.ok(Math.abs(e.bas - deplie.bas) < 1.5, `${mode} : la feuille doit rester ancrée en bas (${e.bas} contre ${deplie.bas})`);
        assert.ok(Math.abs(e.hautBouton - deplie.hautBouton) < 1.5, `${mode} : la poignée doit rester en haut de la feuille`);
        assert.equal(replie ? e.hauteur < deplie.hauteur : Math.abs(e.hauteur - deplie.hauteur) < 1.5, true, `${mode} : hauteur de la feuille`);
      }

      // Focus au clavier : le même contour de 2 px que les autres boutons.
      await poignee.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      const focus = await page.evaluate(() => {
        const el = document.activeElement;
        const cs = getComputedStyle(el);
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
      assert.deepEqual([e.reduite, e.ariaExpanded, e.nom, e.texte], [true, 'false', 'Agrandir la fiche', 'Agrandir'], 'La deuxième fiche s\'ouvre repliée');

      await page.locator('.popup .poignee-fiche').first().click();
      await page.waitForTimeout(450);
      assert.equal((await lire(page)).reduite, false, 'Deuxième fiche dépliée');

      // Et dépliée pour la suivante.
      await ouvrirFalaise(page, REPERES.chironne);
      e = await lire(page);
      assert.deepEqual([e.reduite, e.ariaExpanded, e.nom, e.texte], [false, 'true', 'Réduire la fiche', 'Réduire'], 'La troisième fiche s\'ouvre dépliée');

      // Le détail des voies déplie localement, puis restaure l'état choisi (replié).
      await page.locator('.popup .poignee-fiche').first().click();
      await page.waitForTimeout(450);
      await page.locator('.btn-voir-detail-voies').first().click({ timeout: 8000 });
      await page.waitForSelector('.fiche-voies-detail', { timeout: 5000 });
      assert.equal((await lire(page)).reduite, false, 'Le détail des voies déplie la fiche');
      await page.locator('.btn-retour-fiche').click();
      await page.waitForTimeout(450);
      e = await lire(page);
      assert.deepEqual([e.reduite, e.ariaExpanded, e.texte], [true, 'false', 'Agrandir'], 'Au retour du détail, l\'état replié choisi est restauré');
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
      assert.deepEqual([e.reduite, e.ariaExpanded, e.texte], [false, 'true', 'Réduire'], 'Sans le composant, rien ne se replie');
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
      assert.deepEqual([e.ariaExpanded, e.nom, e.texte], ['false', 'Agrandir la fiche', 'Agrandir'], 'À la mise à niveau, la poignée doit refléter l\'attribut');
    } finally {
      await contexte.close();
    }
  });
});

// Le fond de carte vient d'OpenStreetMap (ODbL) : le crédit doit se lire sans
// clic quand la carte apparaît. MapLibre le replie à la première interaction ;
// un repli forcé au chargement le cachait derrière le bouton « i ».
describe('Attribution OpenStreetMap', () => {
  for (const vue of [
    { nom: 'mobile', options: { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } },
    { nom: 'bureau', options: { viewport: { width: 1280, height: 900 } } },
  ]) {
    test(`le crédit OpenStreetMap est lisible au chargement (${vue.nom}), puis se replie à la 1re interaction`,
      { timeout: 90000 }, async () => {
        const { contexte, page } = await nouveauContexte(navigateur, vue.options);
        try {
          await exposerCarte(page);
          await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
          await attendreCarte(page);
          const lire = () => page.evaluate(() => {
            const inner = document.querySelector('.maplibregl-ctrl-attrib-inner');
            const r = inner.getBoundingClientRect();
            const lien = [...inner.querySelectorAll('a')].find((a) => /openstreetmap\.org\/copyright/.test(a.href));
            return { largeur: r.width, texte: inner.textContent, lien: Boolean(lien) };
          });
          const arrivee = await lire();
          assert.ok(arrivee.largeur > 0, 'Le crédit est masqué à l\'arrivée : il faut un clic pour le lire');
          assert.match(arrivee.texte, /OpenStreetMap/);
          assert.ok(arrivee.lien, 'Le crédit doit renvoyer vers openstreetmap.org/copyright (mention de la licence ODbL)');

          const { width, height } = page.viewportSize();
          await page.mouse.move(width / 2, height / 3);
          await page.mouse.down();
          await page.mouse.move(width / 2 + 60, height / 3 + 30, { steps: 6 });
          await page.mouse.up();
          await page.waitForTimeout(600);
          assert.equal((await lire()).largeur, 0, 'MapLibre devrait replier le crédit à la 1re interaction');
          await page.click('.maplibregl-ctrl-attrib-button');
          assert.ok((await lire()).largeur > 0, 'Le bouton « i » doit rouvrir le crédit');
        } finally {
          await contexte.close();
        }
      });
  }
});

describe('Historique des fiches (?falaise=)', () => {
  const MOBILE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true };
  // Panneau desktop ou popup mobile : le rendu change, l'URL doit se comporter pareil.
  const APPAREILS = [
    { nom: 'desktop', options: {}, fermer: '.panneau-falaise-fermer' },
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

  test("une ancienne clé nom::secteur ouvre la fiche, puis l'URL est réécrite avec le slug", { timeout: 120000 }, async () => {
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

    const { contexte, page } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);
      const reference = (await lire(page)).entrees;

      const lien = await contexte.newPage();
      const erreursLien = [];
      lien.on('pageerror', (e) => erreursLien.push(e.message));
      await lien.goto(`${serveur.base}${CHEMIN_SORTIE}?falaise=${encodeURIComponent(ancienne)}`, { waitUntil: 'domcontentloaded' });
      await attendreFiche(lien, true);
      await lien.waitForFunction((s) => new URLSearchParams(location.search).get('falaise') === s, slug, { timeout: 10000 });
      const ouverte = await lire(lien);
      assert.equal(ouverte.cleFiche, ancienne, "L'ancienne clé n'ouvre pas la bonne fiche");
      assert.equal(ouverte.cle, slug, "L'URL n'a pas été réécrite avec le slug");
      assert.equal(ouverte.entrees, reference, "La réécriture ne doit pas ajouter d'entrée");
      assert.deepEqual(erreursLien, [], 'Erreurs JavaScript détectées');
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
