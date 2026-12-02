// filtres.test.js — parcours réels dans un navigateur : filtres (gîte, pratique, type de voie, cotation, épurer) et recherche.
// Un fichier par thème : node les lance en parallèle (voir tests/LISEZMOI.md).
// Nécessite une connexion : le style du fond de carte vient d'OpenFreeMap.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

import { slugFalaise } from '../../assets/js/donnees.js';
import { demarrerServeur } from '../serveur.js';
import {
  trouverLieux, REPERES, CHEMIN_SORTIE, exposerCarte, attendreCarte, nouveauContexte,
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
        await page.goto(`${serveur.base}/lieux/${lieu}/index.html`, { waitUntil: 'domcontentloaded' });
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
    const geo = await (await fetch(`${serveur.base}/lieux/vallee-drome-diois/data.geojson`)).json();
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

// Filtre « Pratique » (tous / sportive / trad / artif), au niveau du secteur,
// en CHOIX UNIQUE. Trois chiffres doivent tomber d'accord : ce que la couche
// native peint (source + condition posée par map.setFilter), le résumé « N
// secteurs affichés » (falaisesVisibles, le second calcul du même prédicat) et
// le décompte refait ici depuis data.geojson. La taille des cercles suit le
// nombre de voies de la pratique (et du type de voie, s'il est coché).
describe('Filtre « Pratique »', () => {
  const STYLES_DONNEES = { sportive: 'nb_voie_sportive', trad: 'nb_voie_trad', artificielle: 'nb_voie_artificielle' };

  async function secteursDuLieu(lieu) {
    const geo = await (await fetch(`${serveur.base}/lieux/${lieu}/data.geojson`)).json();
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
        await page.goto(`${serveur.base}/lieux/${lieu}/index.html`, { waitUntil: 'domcontentloaded' });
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
      await p2.goto(`${serveur.base}${CHEMIN_SORTIE}?falaise=${slugFalaise(REPERES.lesRoches.nom)}&pratique=artif`,
        { waitUntil: 'domcontentloaded' });
      await p2.waitForSelector('#legende-style', { state: 'attached' });
      await p2.waitForSelector('#panneau-falaise.ouvert .popup, .maplibregl-popup .popup', { timeout: 15000 });
      await p2.waitForTimeout(1500);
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
    const geo = await (await fetch(`${serveur.base}/lieux/vallee-drome-diois/data.geojson`)).json();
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
        await page.goto(`${serveur.base}/lieux/${lieu}/index.html`, { waitUntil: 'domcontentloaded' });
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

// La pastille « Secteurs » de la légende doit montrer la couleur que la carte
// affiche réellement. Hors vue rapprochée (vue d'ensemble ou bouton « Épurer »),
// la couche impose la couleur de base à tous les cercles : la pastille la suit,
// sans quoi elle restait ocre en mode « Couenne » face à des points clay.
// Code partagé par tous les lieux (symboles.js, couche-falaises.js) : la Drôme suffit.
describe('Légende : pastille « Secteurs »', () => {
  const ZOOM_PROCHE = 15;
  const ZOOM_ELOIGNE = 8.5;

  // Couleur de la pastille, et couleur que la couche peint au zoom courant (le
  // style est ['step', ['zoom'], vue éloignée, seuil, couleur du mode]).
  async function lireCouleurs(page) {
    return page.evaluate(() => {
      const enRvb = (c) => {
        const el = document.createElement('span');
        el.style.color = c;
        document.body.appendChild(el);
        const rvb = getComputedStyle(el).color;
        el.remove();
        return rvb;
      };
      const carte = window.__carteTest;
      const expr = carte.getPaintProperty('falaises', 'circle-color');
      const peinte = carte.getZoom() < expr[3] ? expr[2] : expr[4];
      const pastille = document.querySelector('#cle-falaises-zone .dot');
      return { pastille: getComputedStyle(pastille).backgroundColor, carte: enRvb(peinte) };
    });
  }

  test('suit la couleur peinte : celle du mode de près, la couleur de base sinon', { timeout: 120000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);
      const aller = async (zoom) => {
        await page.evaluate(([co, z]) => window.__carteTest.jumpTo({ center: co, zoom: z }), [REPERES.laTour.coord, zoom]);
        await page.waitForTimeout(900);
      };
      const choisir = async (mode) => {
        await page.evaluate((m) => document.querySelector(`#legende-type-voie [data-type-voie="${m}"]`).click(), mode);
        await page.waitForTimeout(700);
      };

      // De près : la pastille change avec le mode, trois couleurs distinctes,
      // chacune égale à celle de la couche.
      await aller(ZOOM_PROCHE);
      const deProche = {};
      for (const mode of ['aucun', 'couenne', 'gv']) {
        await choisir(mode);
        const c = await lireCouleurs(page);
        assert.equal(c.pastille, c.carte, `${mode}, de près : la pastille (${c.pastille}) diffère de la couche (${c.carte})`);
        deProche[mode] = c.pastille;
      }
      assert.equal(new Set(Object.values(deProche)).size, 3,
        `les trois modes doivent donner trois pastilles distinctes (${JSON.stringify(deProche)})`);

      // En vue d'ensemble, mode « Couenne » : les cercles sont de base, la pastille aussi.
      await choisir('couenne');
      await aller(ZOOM_ELOIGNE);
      const loin = await lireCouleurs(page);
      assert.equal(loin.pastille, loin.carte, `vue d'ensemble : la pastille (${loin.pastille}) diffère de la couche (${loin.carte})`);
      assert.equal(loin.pastille, deProche.aucun, 'vue d\'ensemble : la pastille doit être la couleur de base, pas l\'ocre');

      // De près à nouveau : l'ocre revient, puis « Épurer » ramène la couleur de base.
      await aller(ZOOM_PROCHE);
      assert.equal((await lireCouleurs(page)).pastille, deProche.couenne, 'retour de près : l\'ocre revient');
      await page.click('.btn-epuree');
      await page.waitForTimeout(700);
      const epuree = await lireCouleurs(page);
      assert.equal(epuree.pastille, epuree.carte, `vue épurée : la pastille (${epuree.pastille}) diffère de la couche (${epuree.carte})`);
      assert.equal(epuree.pastille, deProche.aucun, 'vue épurée : la pastille doit être la couleur de base');
      await page.click('.btn-epuree');
      await page.waitForTimeout(700);
      assert.equal((await lireCouleurs(page)).pastille, deProche.couenne, 'fin de la vue épurée : l\'ocre revient');
    } finally {
      await contexte.close();
    }
  });
});

// Les cases de filtre (Type de voie, Style d'escalade, Ensoleillement) doivent
// se lire cochées comme non cochées : non cochée, seule la bordure les détache
// du panneau (3:1 exigé, WCAG 1.4.11) ; cochée, le fond plein porte l'état et
// son texte doit rester lisible (AA). Mesuré sur les styles réellement calculés.
describe('Cases de filtre : lisibilité', () => {
  test('cochée et non cochée, la case reste lisible', { timeout: 90000 }, async () => {
    const { contexte, page } = await nouveauContexte(navigateur);
    try {
      await exposerCarte(page);
      await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
      await attendreCarte(page);

      const mesure = await page.evaluate(() => {
        const rvb = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number);
        const lum = (c) => {
          const [r, g, b] = rvb(c).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
        // Fond réel : premier ancêtre au fond opaque (sur bureau, .legende-contenu
        // est transparent et c'est le panneau qui porte le fond).
        const fondDe = (el) => {
          for (let n = el; n; n = n.parentElement) {
            const c = getComputedStyle(n).backgroundColor;
            if (!/rgba\(.*,\s*0\)$/.test(c) && c !== 'transparent') return c;
          }
          return 'rgb(255, 255, 255)';
        };

        const cases = Array.from(document.querySelectorAll('.case-ensoleillement'));
        const nonCochee = cases.find((c) => !c.querySelector('input').checked);
        const cochee = cases.find((c) => c.querySelector('input').checked);
        const s = (el) => getComputedStyle(el);
        const fond = fondDe(nonCochee.parentElement);
        return {
          nbCases: cases.length,
          bordureNonCochee: ratio(s(nonCochee).borderTopColor, fond),
          texteNonCochee: ratio(s(nonCochee).color, fond),
          texteCochee: ratio(s(cochee).color, s(cochee).backgroundColor),
          fondCochee: ratio(s(cochee).backgroundColor, fond),
        };
      });
      assert.ok(mesure.nbCases > 0, 'aucune case de filtre trouvée');
      assert.ok(mesure.bordureNonCochee >= 3,
        `bordure d'une case non cochée : ${mesure.bordureNonCochee.toFixed(2)}:1 sur le panneau, seuil 3:1`);
      assert.ok(mesure.texteNonCochee >= 4.5,
        `texte d'une case non cochée : ${mesure.texteNonCochee.toFixed(2)}:1, seuil AA 4,5:1`);
      assert.ok(mesure.texteCochee >= 4.5,
        `texte d'une case cochée : ${mesure.texteCochee.toFixed(2)}:1, seuil AA 4,5:1`);
      assert.ok(mesure.fondCochee >= 3,
        `fond d'une case cochée : ${mesure.fondCochee.toFixed(2)}:1 sur le panneau, seuil 3:1`);
    } finally {
      await contexte.close();
    }
  });
});
