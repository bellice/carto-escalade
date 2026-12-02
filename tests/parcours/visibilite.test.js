// visibilite.test.js — visibilité des contrôles sur mobile (375 px), sur les trois moteurs.
// Un fichier par thème (voir tests/LISEZMOI.md). Suite de docs/audit-visibilite.md.
// Nécessite une connexion : le style du fond de carte vient d'OpenFreeMap.
//
// Chaque test lit les styles CALCULÉS dans le navigateur : c'est ce que voit
// l'écran, pas ce que le CSS laisse supposer (le min-height de 32 px de
// adaptations.css écrasait une règle tactile de 44 px sans que rien ne le dise).

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright';

import { demarrerServeur } from '../serveur.js';
import {
  REPERES, CHEMIN_SORTIE, exposerCarte, attendreCarte, ouvrirFalaise, nouveauContexte,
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

// Page carte de référence, en contexte tactile à 375 px.
async function ouvrir(nom) {
  const { contexte, page } = await nouveauContexte(navigateurs[nom],
    { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
  await exposerCarte(page);
  await page.goto(serveur.base + CHEMIN_SORTIE, { waitUntil: 'domcontentloaded' });
  await attendreCarte(page, 60000);
  return { contexte, page };
}

// Mesures dans la page : contraste WCAG d'une couleur contre le fond opaque
// réel (premier ancêtre opaque), et boîte tactile. Les couleurs calculées sont
// toutes en rgb()/rgba() sur les trois moteurs pour les valeurs du site.
const MESURES = () => {
  const rvb = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number);
  const lum = (c) => {
    const [r, g, b] = rvb(c).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const fondDe = (el) => {
    for (let n = el; n; n = n.parentElement) {
      const c = getComputedStyle(n).backgroundColor;
      if (!/rgba\(.*,\s*0\)$/.test(c) && c !== 'transparent') return c;
    }
    return 'rgb(255, 255, 255)';
  };
  return { ratio, fondDe };
};

// Contraste de la bordure d'un contrôle contre le fond sur lequel il est posé.
// La couleur calculée est lue sans l'opacité : un bouton désactivé est grisé à
// dessein (exempté par WCAG), c'est son état actif qui doit tenir le seuil.
async function contrasteBordure(page, selecteur) {
  return page.evaluate(([sel, src]) => {
    const { ratio, fondDe } = new Function(`return (${src})()`)();
    const el = document.querySelector(sel);
    if (!el) return null;
    const cs = getComputedStyle(el);
    return {
      largeur: parseFloat(cs.borderTopWidth),
      ratio: ratio(cs.borderTopColor, fondDe(el.parentElement)),
      boite: [el.getBoundingClientRect().width, el.getBoundingClientRect().height],
    };
  }, [selecteur, MESURES.toString()]);
}

// Seuil de la cible terrain (audit) : 4,5:1 pour une interface, au-dessus du
// 3:1 de WCAG 1.4.11. --muted (6,19:1 sur --paper, 5,47:1 sur --stone) le tient.
const SEUIL_BORDURE = 4.5;

describe('Bordure des contrôles : visible sur le fond', () => {
  for (const nom of Object.keys(MOTEURS)) {
    test(`${nom} : les contrôles à contour tiennent ${SEUIL_BORDURE}:1 contre leur fond`, { timeout: 150000 }, async (t) => {
      if (!navigateurs[nom]) return t.skip(`${nom} indisponible sur cette machine`);
      const { contexte, page } = await ouvrir(nom);
      try {
        const manques = [];
        const verifier = async (etat, selecteur) => {
          const m = await contrasteBordure(page, selecteur);
          if (!m) return manques.push(`${etat} : « ${selecteur} » introuvable`);
          if (m.largeur < 1) manques.push(`${etat} : ${selecteur} sans bordure (${m.largeur}px)`);
          else if (m.ratio < SEUIL_BORDURE) manques.push(`${etat} : ${selecteur} ${m.ratio.toFixed(2)}:1`);
        };

        // Vue Carte
        for (const s of ['.btn-preparer', '.btn-epuree', '.btn-tout-voir', '.recherche-champ input', '.recherche .btn-centrer']) {
          await verifier('carte', s);
        }
        // Vue Filtres
        await page.click('#btn-vue-filtres');
        await page.waitForTimeout(400);
        for (const s of ['.legende-cotation-bornes select', '#reinitialiser-filtres', '.recherche-champ input', '.recherche .btn-centrer']) {
          await verifier('filtres', s);
        }
        await page.click('#btn-vue-carte');
        await page.waitForTimeout(300);

        // Fiche, puis détail des voies
        await ouvrirFalaise(page, REPERES.laTour);
        for (const s of ['.popup .btn-voir-detail-voies', '.popup .gps-copie']) await verifier('fiche', s);
        await page.click('.popup .btn-voir-detail-voies');
        await page.waitForSelector('.btn-tri-voies', { timeout: 10000 });
        await page.waitForTimeout(400);
        for (const s of ['.btn-retour-fiche', '.btn-tri-voies:not(.actif)']) await verifier('détail des voies', s);

        assert.deepEqual(manques, [], `${nom} : contrôles dont le contour se confond avec le fond`);
      } finally {
        await contexte.close();
      }
    });
  }
});
