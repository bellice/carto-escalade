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
// 3:1 de WCAG 1.4.11. --muted (8,03:1 sur --paper, 7,10:1 sur --stone) le tient.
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

// Cibles tactiles : 44 px, sur tous les états où le site propose une action,
// fiches comprises. tests/parcours/mobile.test.js ne mesure que des pages sans
// fiche ouverte, avec un plancher de 24 px (WCAG 2.5.8) : les liens de la fiche
// à 20 px et les champs à 32-39 px y passaient.
// Exemptions, comme ailleurs dans le dépôt : les noms de site et de secteur de
// la carte (contrôle équivalent : la recherche), et les liens placés dans une
// phrase (WCAG 2.5.5, exception « inline » : les agrandir déborderait sur les
// lignes voisines).
const PETITES_CIBLES = () => {
  const out = [];
  for (const el of document.querySelectorAll('a, button, input, select, summary, [role=button]')) {
    if (el.classList.contains('label-site') || el.classList.contains('label-secteur')) continue;
    if (el.closest('[inert], [hidden]')) continue;
    const b = el.getBoundingClientRect();
    if (!b.width || !b.height) continue;
    if (getComputedStyle(el).visibility === 'hidden') continue;
    // Les lignes d'un champ radio ou case sont portées par leur <label>.
    if (el.matches('input[type=radio], input[type=checkbox]')) continue;
    if (el.tagName === 'A' && el.parentElement &&
        [...el.parentElement.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const ap = getComputedStyle(el, '::after');
    const etendue = ap.content && ap.content !== 'none' && ap.position === 'absolute';
    const h = Math.max(b.height, etendue ? parseFloat(ap.height) || 0 : 0);
    const l = Math.max(b.width, etendue ? parseFloat(ap.width) || 0 : 0);
    if (h < 43.5 || l < 43.5) {
      out.push(`${Math.round(l)}x${Math.round(h)} « ${(el.getAttribute('aria-label') || el.textContent || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 30)} »`);
    }
  }
  return out;
};

describe('Cibles tactiles : 44 px partout, fiches comprises', () => {
  for (const nom of Object.keys(MOTEURS)) {
    test(`${nom} : carte, filtres, fiche de secteur, détail des voies, fiche de parking`, { timeout: 180000 }, async (t) => {
      if (!navigateurs[nom]) return t.skip(`${nom} indisponible sur cette machine`);
      const { contexte, page } = await ouvrir(nom);
      try {
        const petites = {};
        const mesurer = async (etat) => { petites[etat] = await page.evaluate(PETITES_CIBLES); };
        await mesurer('carte');
        await page.fill('.recherche-champ input', 'a');
        await mesurer('recherche saisie');
        await page.fill('.recherche-champ input', '');
        await page.click('#btn-vue-filtres');
        await page.waitForTimeout(400);
        await mesurer('filtres');
        await page.click('#btn-vue-carte');
        await page.waitForTimeout(300);

        await ouvrirFalaise(page, REPERES.laTour);
        await mesurer('fiche de secteur');
        await page.click('.popup .btn-voir-detail-voies');
        await page.waitForSelector('.btn-tri-voies', { timeout: 10000 });
        await page.waitForTimeout(400);
        await mesurer('détail des voies');

        // Fiche de parking : page neuve (les marqueurs hors de la vue ne sont pas dans le DOM),
        // sur le parking qui dessert le plus de secteurs, donc la liste la plus longue.
        const neuve = await ouvrir(nom);
        try {
          const parking = await neuve.page.evaluate(async () => {
            const geo = await (await fetch('data.geojson')).json();
            const compte = new Map();
            for (const f of geo.features) for (const n of f.properties.parking_associe || []) compte.set(n, (compte.get(n) || 0) + 1);
            const nom = [...compte.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
            [...document.querySelectorAll('.maplibregl-marker')]
              .find((e) => (e.getAttribute('aria-label') || '').includes(nom))?.click();
            return nom;
          });
          assert.ok(parking, 'aucun parking associé dans les données');
          await neuve.page.waitForSelector('.popup .actions', { timeout: 10000 });
          await neuve.page.waitForTimeout(500);
          petites['fiche de parking'] = await neuve.page.evaluate(PETITES_CIBLES);
        } finally {
          await neuve.contexte.close();
        }

        const restes = Object.fromEntries(Object.entries(petites).filter(([, v]) => v.length));
        assert.deepEqual(restes, {}, `${nom} : cibles sous 44 px`);
      } finally {
        await contexte.close();
      }
    });
  }

  for (const chemin of ['/index.html', '/404.html', '/mentions-legales.html', '/sources.html']) {
    test(`chromium : ${chemin}`, { timeout: 60000 }, async (t) => {
      if (!navigateurs.chromium) return t.skip('chromium indisponible sur cette machine');
      const { contexte, page } = await nouveauContexte(navigateurs.chromium,
        { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
      try {
        await page.goto(serveur.base + chemin, { waitUntil: 'networkidle' });
        assert.deepEqual(await page.evaluate(PETITES_CIBLES), [], `${chemin} : cibles sous 44 px`);
      } finally {
        await contexte.close();
      }
    });
  }
});

// Curseur « Trajet depuis le gîte » : un contrôle natif dont le rendu change
// d'un moteur à l'autre. Mesuré dans les PIXELS d'une capture, pas dans le
// CSS : WebKit peignait un pouce blanc (1,04:1 contre --paper) et une piste
// restante à 1,43:1, Chromium une piste restante à 2:1.
describe('Curseur de trajet : pouce et piste visibles', () => {
  for (const nom of Object.keys(MOTEURS)) {
    test(`${nom} : pouce et piste restante se détachent du panneau`, { timeout: 120000 }, async (t) => {
      if (!navigateurs[nom]) return t.skip(`${nom} indisponible sur cette machine`);
      const { contexte, page } = await ouvrir(nom);
      try {
        await page.click('#btn-vue-filtres');
        await page.waitForSelector('#legende-temps:not([hidden])', { timeout: 10000 });
        // À mi-course : une partie réglée à gauche, une piste restante à droite.
        await page.evaluate(() => {
          const r = document.querySelector('#filtre-temps');
          r.value = String(Math.round((Number(r.min) + Number(r.max)) / 2 / 5) * 5);
          r.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await page.waitForTimeout(300);
        const curseur = page.locator('#filtre-temps');
        const png = (await curseur.screenshot()).toString('base64');
        const part = Number(await curseur.evaluate((r) => getComputedStyle(r).getPropertyValue('--part')));
        const pouce = await curseur.evaluate((r) => parseFloat(getComputedStyle(r).getPropertyValue('--pouce')));

        // Le PNG est décodé par un navigateur (page vierge), pas par un décodeur écrit ici.
        const lire = await contexte.newPage();
        const mesure = await lire.evaluate(async ([b64, p, d]) => {
          const img = new Image();
          img.src = `data:image/png;base64,${b64}`;
          await img.decode();
          const cv = document.createElement('canvas');
          cv.width = img.width; cv.height = img.height;
          const ctx = cv.getContext('2d');
          ctx.drawImage(img, 0, 0);
          const lum = ([r, g, b]) => {
            const [x, y, z] = [r, g, b].map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
            return 0.2126 * x + 0.7152 * y + 0.0722 * z;
          };
          const papier = [251, 250, 246];
          const rapport = (c) => { const [a, b] = [lum(c), lum(papier)]; return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
          const pixel = (x, y) => Array.from(ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data).slice(0, 3);
          const cy = img.height / 2;
          const cx = d / 2 + (img.width - d) * p;
          // Au-dessus de la piste (8 px) et dans le disque du pouce (rayon d/2) : rien d'autre que le pouce.
          const pouce = rapport(pixel(cx, cy - 10));
          // Piste restante : le pixel le plus contrasté d'une colonne à droite du pouce.
          const x = Math.min(img.width - 6, cx + d / 2 + 30);
          let piste = 0;
          for (let y = cy - 6; y <= cy + 6; y += 1) piste = Math.max(piste, rapport(pixel(x, y)));
          return { pouce, piste };
        }, [png, part, pouce]);

        assert.ok(mesure.pouce >= 3, `${nom} : pouce du curseur ${mesure.pouce.toFixed(2)}:1 contre le panneau, seuil 3:1`);
        assert.ok(mesure.piste >= 3, `${nom} : piste restante ${mesure.piste.toFixed(2)}:1 contre le panneau, seuil 3:1`);
      } finally {
        await contexte.close();
      }
    });
  }
});

// Repère couenne / grande voie du détail des voies : l'ocre fait 3,08:1 sur
// --paper et 2,88:1 sur une ligne zébrée. Mesuré dans les pixels, sur une ligne
// zébrée et sur une ligne qui ne l'est pas : le repère est la seule marque du
// type de voie, rien d'autre ne le dit sur la ligne.
describe('Détail des voies : repère couenne sur les deux fonds', () => {
  for (const nom of Object.keys(MOTEURS)) {
    test(`${nom} : le repère se détache de la ligne zébrée comme de la ligne unie`, { timeout: 120000 }, async (t) => {
      if (!navigateurs[nom]) return t.skip(`${nom} indisponible sur cette machine`);
      const { contexte, page } = await ouvrir(nom);
      try {
        await ouvrirFalaise(page, REPERES.laTour);
        await page.click('.popup .btn-voir-detail-voies');
        await page.waitForSelector('.btn-tri-voies', { timeout: 10000 });
        await page.waitForTimeout(400);

        const lecteur = await contexte.newPage();
        const lum = ([r, g, b]) => {
          const [x, y, z] = [r, g, b].map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
          return 0.2126 * x + 0.7152 * y + 0.0722 * z;
        };
        const rapport = (a, b) => { const [x, y] = [lum(a), lum(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

        for (const [ligne, selecteur] of [
          ['ligne unie', '.detail-voie:not(.detail-voie-impaire) .histo-swatch.couenne'],
          ['ligne zébrée', '.detail-voie-impaire .histo-swatch.couenne'],
        ]) {
          const repere = page.locator(selecteur).first();
          assert.ok(await repere.count(), `${nom} : aucun repère couenne sur une ${ligne}`);
          await repere.scrollIntoViewIfNeeded();
          const b = await repere.boundingBox();
          const marge = 8;
          const png = (await page.screenshot({
            clip: { x: b.x - marge, y: b.y - marge, width: b.width + 2 * marge, height: b.height + 2 * marge },
          })).toString('base64');
          // Trois pixels sur l'axe horizontal du centre : le remplissage, juste
          // hors du carré (le contour, s'il existe), puis le fond de la ligne.
          const cy = marge + b.height / 2;
          const points = [[marge + b.width / 2, cy], [marge - 0.5, cy], [marge - 5, cy]];
          const [remplissage, bord, fond] = await lecteur.evaluate(async ([b64, pts]) => {
            const img = new Image();
            img.src = `data:image/png;base64,${b64}`;
            await img.decode();
            const cv = document.createElement('canvas');
            cv.width = img.width; cv.height = img.height;
            const ctx = cv.getContext('2d');
            ctx.drawImage(img, 0, 0);
            return pts.map(([x, y]) => Array.from(ctx.getImageData(Math.floor(x), Math.floor(y), 1, 1).data).slice(0, 3));
          }, [png, points]);
          // La limite du repère : son remplissage ou son contour, le plus contrasté des deux contre le fond.
          const limite = Math.max(rapport(remplissage, fond), rapport(bord, fond));
          assert.ok(limite >= 3,
            `${nom}, ${ligne} : repère couenne ${limite.toFixed(2)}:1 contre le fond (${fond}), seuil 3:1`);
        }
      } finally {
        await contexte.close();
      }
    });
  }
});

// Texte secondaire : tout texte peint en --muted atteint AAA (7:1) contre son
// fond réel, sur les pages et dans les fiches. Les libellés posés sur la carte
// (voile translucide sur un fond de carte variable) sont couverts par le test
// statique des fonds de carte, et les contrôles désactivés sont exemptés par WCAG.
const TEXTE_MUTED_SOUS_AAA = () => {
  const rgba = (c) => { const v = c.match(/[\d.]+/g).map(Number); return [v[0], v[1], v[2], v.length > 3 ? v[3] : 1]; };
  const lum = ([r, g, b]) => {
    const [x, y, z] = [r, g, b].map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * x + 0.7152 * y + 0.0722 * z;
  };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  // Fond réel : les couches des ancêtres jusqu'à la première opaque, composées
  // (la zébrure des lignes de voies est un noir à 3 %, pas un noir).
  const fondDe = (el) => {
    const couches = [];
    for (let n = el; n; n = n.parentElement) {
      const c = rgba(getComputedStyle(n).backgroundColor);
      if (c[3] > 0) couches.push(c);
      if (c[3] >= 1) break;
    }
    let base = [255, 255, 255];
    for (const [r, g, b, a] of couches.reverse()) base = [r * a + base[0] * (1 - a), g * a + base[1] * (1 - a), b * a + base[2] * (1 - a)];
    return base;
  };
  const muted = getComputedStyle(document.documentElement).getPropertyValue('--muted').trim();
  const sonde = document.createElement('i');
  sonde.style.color = muted;
  document.body.appendChild(sonde);
  const cible = getComputedStyle(sonde).color;
  sonde.remove();
  const trop_pales = [];
  let vus = 0;
  for (const el of document.querySelectorAll('body *')) {
    if (!el.checkVisibility?.() || el.closest('[inert], [hidden], #map .maplibregl-marker, svg')) continue;
    if (el.closest(':disabled')) continue;
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const cs = getComputedStyle(el);
    if (cs.color !== cible) continue;
    vus += 1;
    const r = ratio(rgba(cs.color), fondDe(el));
    if (r < 7) trop_pales.push(`${r.toFixed(2)}:1 ${el.tagName.toLowerCase()}.${[...el.classList].join('.')} « ${el.textContent.trim().slice(0, 24)} »`);
  }
  return { vus, trop_pales };
};

describe('Texte secondaire : AAA sur son fond', () => {
  for (const nom of Object.keys(MOTEURS)) {
    test(`${nom} : le texte en --muted tient 7:1 sur la carte, les filtres, la fiche et le détail des voies`, { timeout: 150000 }, async (t) => {
      if (!navigateurs[nom]) return t.skip(`${nom} indisponible sur cette machine`);
      const { contexte, page } = await ouvrir(nom);
      try {
        const resultats = {};
        let total = 0;
        const mesurer = async (etat) => {
          const m = await page.evaluate(TEXTE_MUTED_SOUS_AAA);
          total += m.vus;
          if (m.trop_pales.length) resultats[etat] = m.trop_pales;
        };
        await mesurer('carte');
        await page.click('#btn-vue-filtres');
        await page.waitForTimeout(400);
        await mesurer('filtres');
        await page.click('#btn-vue-carte');
        await page.waitForTimeout(300);
        await ouvrirFalaise(page, REPERES.laTour);
        await mesurer('fiche de secteur');
        await page.click('.popup .btn-voir-detail-voies');
        await page.waitForSelector('.btn-tri-voies', { timeout: 10000 });
        await page.waitForTimeout(400);
        await mesurer('détail des voies');
        assert.ok(total > 10, `${nom} : seulement ${total} textes en --muted trouvés, la sonde ne mesure plus rien`);
        assert.deepEqual(resultats, {}, `${nom} : texte secondaire sous 7:1`);
      } finally {
        await contexte.close();
      }
    });
  }

  for (const chemin of ['/index.html', '/sources.html', '/mentions-legales.html']) {
    test(`chromium : ${chemin}`, { timeout: 60000 }, async (t) => {
      if (!navigateurs.chromium) return t.skip('chromium indisponible sur cette machine');
      const { contexte, page } = await nouveauContexte(navigateurs.chromium,
        { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
      try {
        await page.goto(serveur.base + chemin, { waitUntil: 'networkidle' });
        const m = await page.evaluate(TEXTE_MUTED_SOUS_AAA);
        assert.deepEqual(m.trop_pales, [], `${chemin} : texte secondaire sous 7:1`);
      } finally {
        await contexte.close();
      }
    });
  }
});
