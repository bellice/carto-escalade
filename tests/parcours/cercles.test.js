// cercles.test.js — rendu des cercles de secteurs sur la carte, sur les trois moteurs.
// Un fichier par thème (voir tests/LISEZMOI.md).
// Nécessite une connexion : le style du fond de carte vient d'OpenFreeMap.
//
// Ce test lit les PIXELS réellement peints par MapLibre, pas seulement le style :
// c'est le rendu qui décide si l'ocre du mode « Couenne » se détache du fond.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright';

import { demarrerServeur } from '../serveur.js';
import {
  REPERES, CHEMIN_SORTIE, exposerCarte, attendreCarte, nouveauContexte,
} from '../aide-carte.js';

const MOTEURS = { chromium, firefox, webkit };

let serveur;
// Un moteur absent de la machine fait sauter ses tests au lieu de rougir la suite.
const navigateurs = {};

before(async () => {
  serveur = await demarrerServeur();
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
  await serveur?.arreter();
});

// Couleurs de remplissage attendues par mode (valeurs de tokens.css) et
// tolérance par canal : l'anti-aliasing et la gestion des couleurs varient d'un
// moteur à l'autre.
const MODES = [
  { mode: 'aucun', remplissage: [168, 69, 47] },   // --clay
  { mode: 'couenne', remplissage: [184, 135, 43] }, // --couenne
  { mode: 'gv', remplissage: [92, 58, 33] },        // --gv
];
const TOLERANCE = 16;
// Luminance maximale (0-255) d'un pixel de contour : --ink vaut environ 40.
const LUMA_CONTOUR_MAX = 90;

describe('Cercles de la carte : fond et contour réellement peints', () => {
  for (const nom of Object.keys(MOTEURS)) {
    test(`${nom} : disque à la couleur du mode, entouré d'un contour sombre`, { timeout: 150000 }, async (t) => {
      if (!navigateurs[nom]) return t.skip(`${nom} indisponible sur cette machine`);
      const { contexte, page } = await nouveauContexte(navigateurs[nom], { viewport: { width: 1000, height: 700 } });
      try {
        await exposerCarte(page);
        await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
        await attendreCarte(page, 60000);

        // Le contour est posé depuis --ink, pas en littéral blanc.
        const stroke = await page.evaluate(() => ({
          couleur: window.__carteTest.getPaintProperty('falaises', 'circle-stroke-color'),
          ink: getComputedStyle(document.documentElement).getPropertyValue('--ink').trim(),
        }));
        assert.ok(stroke.couleur, `${nom} : pas de couleur de contour sur la couche`);
        const rvb = (c) => (typeof c === 'string' ? c : `rgb(${[c.r, c.g, c.b].map((x) => Math.round(x * 255)).join(',')})`);
        assert.notEqual(rvb(stroke.couleur).toLowerCase(), '#ffffff', `${nom} : le halo blanc est revenu`);

        // Secteur mixte (couennes et grandes voies) : son cercle existe dans les trois modes.
        await page.evaluate((co) => window.__carteTest.jumpTo({ center: co, zoom: 15.5 }), REPERES.laTour.coord);
        await page.waitForTimeout(1500);

        for (const { mode, remplissage } of MODES) {
          await page.evaluate((m) => document.querySelector(`#legende-type-voie [data-type-voie="${m}"]`).click(), mode);
          await page.waitForTimeout(900);
          const mesure = await page.evaluate((co) => new Promise((resolve) => {
            const carte = window.__carteTest;
            // Lecture du canevas DANS l'évènement de rendu : le tampon WebGL
            // y est encore valide sans preserveDrawingBuffer.
            carte.once('render', () => {
              const trouve = carte.queryRenderedFeatures(carte.project(co), { layers: ['falaises'] })[0];
              if (!trouve) { resolve({ erreur: 'aucun cercle sous le point visé' }); return; }
              const rayon = trouve.properties.r;
              const canevas = carte.getCanvas();
              const copie = document.createElement('canvas');
              copie.width = canevas.width;
              copie.height = canevas.height;
              const ctx = copie.getContext('2d', { willReadFrequently: true });
              ctx.drawImage(canevas, 0, 0);
              const echelle = canevas.width / canevas.clientWidth;
              const centre = carte.project(co);
              const cx = Math.round(centre.x * echelle);
              const cy = Math.round(centre.y * echelle);
              const lire = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3));
              const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
              // Contour : pixel le plus sombre dans une petite fenêtre autour du bord,
              // à quatre angles. Fenêtre de 3 px pour absorber l'anti-aliasing.
              const bords = [0, 90, 180, 270].map((deg) => {
                const a = (deg * Math.PI) / 180;
                const bx = Math.round(cx + Math.cos(a) * rayon * echelle);
                const by = Math.round(cy + Math.sin(a) * rayon * echelle);
                let mini = 255;
                for (let dx = -3; dx <= 3; dx++) for (let dy = -3; dy <= 3; dy++) {
                  mini = Math.min(mini, luma(lire(bx + dx, by + dy)));
                }
                return mini;
              });
              resolve({ rayon, centre: lire(cx, cy), bords });
            });
            carte.triggerRepaint();
          }), REPERES.laTour.coord);

          assert.equal(mesure.erreur, undefined, `${nom}/${mode} : ${mesure.erreur}`);
          const ecart = mesure.centre.map((v, i) => Math.abs(v - remplissage[i]));
          assert.ok(Math.max(...ecart) <= TOLERANCE,
            `${nom}/${mode} : le centre du disque vaut rgb(${mesure.centre}), attendu environ rgb(${remplissage}) — cercle non peint ou mauvaise couleur`);
          for (const luma of mesure.bords) {
            assert.ok(luma <= LUMA_CONTOUR_MAX,
              `${nom}/${mode} : pas de contour sombre au bord du disque (luminance ${luma.toFixed(0)}, max ${LUMA_CONTOUR_MAX})`);
          }
        }
      } finally {
        await contexte.close();
      }
    });
  }
});
