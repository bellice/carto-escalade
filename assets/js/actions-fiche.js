// actions-fiche.js — toutes les actions déclenchées DEPUIS le contenu d'une
// fiche (popup mobile ou panneau desktop) : poignée, détail des voies, tri,
// réessai, partage, navigation vers un secteur ou un parking. La copie des
// coordonnées GPS est le Custom Element <bouton-gps> (bouton-gps.js), et le
// bouton de la poignée l'est aussi : <poignee-fiche> (poignee-fiche.js) émet
// « basculer-fiche », dont la décision reste ici.
//
// UN SEUL écouteur délégué, posé une fois, qui retrouve sa cible par closest()
// à chaque clic — plutôt que ré-attacher des écouteurs sur des nœuds précis à
// chaque ouverture. Robuste à toute réécriture du contenu par MapLibre (bug
// observé : la poignée ne répondait plus après un déplacement de la carte).
//
// Extrait de carte.js, où il pesait 120 lignes alors qu'il ne touchait que
// TROIS variables de sa closure — d'où l'interface réduite ci-dessous. C'est
// un répartiteur : il n'a aucun état propre et ne connaît pas la carte.

import { estDesktop } from './carte-utils.js';
import {
  synchroniserPoignee,
  afficherDetailVoies,
  masquerDetailVoies,
  basculerTriDetailVoies,
  remplirPlaceholderVoies,
} from './marqueurs.js';

const DUREE_CONFIRMATION = 1500;

// urlRoute        : (idSite) => URL du fichier de détail des voies
// lireFicheReduite / ecrireFicheReduite : l'état replié est PARTAGÉ avec le
//                   reste de la carte (voir etat.js), d'où l'accesseur plutôt
//                   qu'une copie locale qui divergerait.
// popupCourante   : () => la fiche suivie, ou null
// allerVers       : (nom, origineCle) => navigation
// slugDe          : (cle) => slug d'URL de la falaise, ou undefined
export function cablerActionsFiche({
  urlRoute, lireFicheReduite, ecrireFicheReduite, popupCourante, allerVers, slugDe,
}) {
  document.addEventListener('click', (e) => {
    // Détail des voies : swap de contenu dans la MÊME fiche, voir marqueurs.js.
    const btnDetail = e.target.closest('.btn-voir-detail-voies');
    if (btnDetail) {
      const popupEl = btnDetail.closest('.popup');
      const placeholder = btnDetail.closest('.voies-histo-placeholder');
      if (popupEl && placeholder) {
        afficherDetailVoies(popupEl, placeholder.dataset.routeFalaise);
      }
      return;
    }

    const btnRetour = e.target.closest('.btn-retour-fiche');
    if (btnRetour) {
      const popupEl = btnRetour.closest('.popup');
      // Restaure l'état replié tel qu'il était AVANT l'ouverture du détail :
      // afficherDetailVoies ne le modifie jamais (voir marqueurs.js).
      if (popupEl) masquerDetailVoies(popupEl, lireFicheReduite());
      return;
    }

    // On repart du placeholder lui-même, qui porte encore ses data-route.
    const btnReessayer = e.target.closest('.btn-reessayer-voies');
    if (btnReessayer) {
      const placeholder = btnReessayer.closest('.voies-histo-placeholder');
      if (placeholder) remplirPlaceholderVoies(placeholder, urlRoute);
      return;
    }

    const btnTri = e.target.closest('.btn-tri-voies');
    if (btnTri) {
      const popupEl = btnTri.closest('.popup');
      const placeholder = btnTri.closest('.voies-histo-placeholder');
      if (popupEl && placeholder) {
        basculerTriDetailVoies(popupEl, placeholder.dataset.routeFalaise, btnTri.dataset.tri);
      }
      return;
    }

    // Construit le même lien profond que lit le handler ?falaise= de navigation.js
    // (le slug). navigator.share quand il existe (feuille de partage native),
    // repli presse-papiers sinon.
    const btnPartager = e.target.closest('.btn-partager');
    if (btnPartager) {
      const slug = slugDe(btnPartager.dataset.cle);
      // Sans slug, aucun lien valable à partager : une clé nom::secteur n'ouvre plus rien.
      if (!slug) return;
      const url = `${location.origin}${location.pathname}?falaise=${encodeURIComponent(slug)}`;
      if (navigator.share) {
        navigator.share({ title: btnPartager.dataset.nom, url }).catch(() => {});
      } else {
        const texteOriginal = btnPartager.textContent;
        navigator.clipboard.writeText(url).then(() => {
          btnPartager.textContent = 'Lien copié !';
          setTimeout(() => { btnPartager.textContent = texteOriginal; }, DUREE_CONFIRMATION);
        });
      }
      return;
    }

    // Les lignes .parking-ligne empruntent le même chemin que les .lien-secteur.
    const lienSecteur = e.target.closest('.lien-secteur, .parking-ligne');
    if (lienSecteur) {
      const popupEl = lienSecteur.closest('.popup');
      const origineCle = popupEl ? popupEl.dataset.cle : undefined;
      // Sur desktop, si c'est le PANNEAU falaise qui est ouvert, on le laisse :
      // les panneaux gauche et droit sont indépendants, et garder la fiche
      // ouverte conserve le contexte pendant qu'on affiche le parking associé.
      const courante = popupCourante();
      if (courante && !(estDesktop() && courante.estPanneauFalaise)) {
        courante.remove();
      }
      allerVers(lienSecteur.dataset.nom, origineCle);
    }
  });

  // La poignée ne décide pas : elle signale qu'on a activé son bouton. On
  // bascule ici l'état replié/déplié, partagé avec le reste de la carte (voir
  // etat.js), puis on le lui rend par synchroniserPoignee.
  document.addEventListener('basculer-fiche', (e) => {
    const poignee = e.target.closest('poignee-fiche');
    const contenu = poignee && poignee.closest('.maplibregl-popup-content');
    if (!contenu) return;
    const reduite = contenu.classList.toggle('fiche-reduite');
    ecrireFicheReduite(reduite);
    synchroniserPoignee(poignee, reduite);
  });

  // Glissé sur la poignée : même état replié/déplié que le clic, avec un cran de
  // plus vers le bas, la fermeture (comme la croix : popup.remove()). Un glissé
  // vers le bas qui va loin ferme directement, même depuis la fiche dépliée.
  // Le détail des voies, plein écran, ne se glisse pas.
  document.addEventListener('glisser-fiche', (e) => {
    const poignee = e.target.closest('poignee-fiche');
    const contenu = poignee && poignee.closest('.maplibregl-popup-content');
    if (!contenu || contenu.classList.contains('detail-voies-ouvert')) return;
    const reduite = contenu.classList.contains('fiche-reduite');
    const bas = e.detail.sens === 'bas';
    if (bas && (reduite || e.detail.loin)) {
      const courante = popupCourante();
      if (courante) courante.remove();
      return;
    }
    if (bas === reduite) return; // bas sur dépliée = replier, haut sur repliée = déplier
    contenu.classList.toggle('fiche-reduite', bas);
    ecrireFicheReduite(bas);
    synchroniserPoignee(poignee, bas);
  });
}
