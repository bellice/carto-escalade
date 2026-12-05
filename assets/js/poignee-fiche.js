// poignee-fiche.js — Custom Element <poignee-fiche> : la poignée qui replie et
// déplie la fiche mobile.
//
// Sans Shadow DOM (README, « Composants ») : le composant dépend des feuilles
// globales (.popup .poignee-fiche). Il ENVELOPPE un vrai <button>, écrit dans
// le HTML par popups.js : Entrée et Espace sont ceux du bouton natif. Tant que
// ce module n'est pas chargé, ou s'il échoue, la poignée reste un <button>
// natif, focusable, qui ne replie pas.
//
// Le composant NE DÉCIDE PAS de l'état :
//  - un clic émet l'événement « basculer-fiche » (il bouillonne jusqu'au
//    document) ; actions-fiche.js bascule l'état replié/déplié, partagé avec
//    le reste de la carte (etat.js, ficheReduite), et la classe fiche-reduite
//    de la feuille ;
//  - un glissé vertical sur la poignée fait suivre la feuille au doigt, puis
//    émet « glisser-fiche » ({sens: 'bas' | 'haut', loin}) s'il dépasse un seuil ;
//    « loin » demande la fermeture directe.
//    Le clic et la croix restent l'alternative sans geste. Seule la poignée
//    est glissable : la feuille entière entrerait en conflit avec son scroll ;
//  - l'application lui rend l'état par l'attribut `reduite` (voir
//    synchroniserPoignee, marqueurs.js, appelée aussi à l'ouverture d'une fiche
//    et à la sortie du détail des voies) ; le composant l'observe et en tire
//    aria-expanded, le nom accessible et le texte.
//
// Chargé par import() depuis demarrer-sortie.js, sans bloquer la carte. Un
// attribut posé avant la définition est lu à la mise à niveau : le navigateur
// appelle alors attributeChangedCallback pour chaque attribut observé présent.

const SEUIL_CLIC = 8; // px : en deçà, un geste reste un clic
const SEUIL_DISTANCE = 0.25; // part de la hauteur de la feuille
const SEUIL_LOIN = 0.7; // au-delà, le glissé vers le bas demande la fermeture
const SEUIL_VITESSE = 0.5; // px/ms
// Suit le doigt par la propriété `translate`, pas `transform` : la feuille
// (.maplibregl-popup) force `transform: none !important`, ce que `translate`
// contourne. Elle déplace le contenu et la croix de fermeture ensemble.
// prefers-reduced-motion est déjà couvert par adaptations.css (durées
// ramenées à 0,01 ms, !important).
const RETOUR = 'translate 0.2s ease';

// Hauteur de la fiche dépliée en px : la variable CSS --hauteur-depliee, posée
// sur la feuille, est résolue par un élément témoin. Le composant ne touche pas
// aux classes de la feuille, il lit seulement ce que la CSS lui donne.
function hauteurDepliee(contenu) {
  const temoin = document.createElement('div');
  temoin.style.position = 'absolute';
  temoin.style.visibility = 'hidden';
  temoin.style.height = 'var(--hauteur-depliee)';
  contenu.append(temoin);
  const hauteur = temoin.offsetHeight;
  temoin.remove();
  return hauteur;
}

// Absent en dehors d'un navigateur.
if (typeof customElements !== 'undefined' && !customElements.get('poignee-fiche')) {
  customElements.define('poignee-fiche', class PoigneeFiche extends HTMLElement {
    static get observedAttributes() {
      return ['reduite'];
    }

    connectedCallback() {
      if (this.ecoute) return; // déjà amélioré (nœud reconnecté)
      const bouton = this.querySelector('button');
      if (!bouton) return; // rien à améliorer sans bouton
      this.ecoute = true;
      bouton.addEventListener('click', (e) => {
        // Le clic qui suit un glissé : détail 0 pour un clic au clavier, qui reste servi.
        if (this.glisse && e.detail > 0) { this.glisse = false; return; }
        this.dispatchEvent(new CustomEvent('basculer-fiche', { bubbles: true }));
      });
      this.suivreGlisse(bouton);
      this.afficher();
    }

    // Les éléments de la feuille sont cherchés à chaque geste : sur desktop la
    // poignée est masquée et n'a pas de feuille, le glissé ne démarre pas.
    suivreGlisse(bouton) {
      let geste = null;
      const terminer = (e, valide) => {
        if (!geste) return;
        const { popup, contenu, dy, hauteur, t } = geste;
        geste = null;
        const distance = Math.abs(dy);
        const glisse = valide && distance > SEUIL_CLIC;
        this.glisse = glisse;
        const assez = glisse && (distance > SEUIL_DISTANCE * hauteur
          || distance / Math.max(e.timeStamp - t, 1) > SEUIL_VITESSE);
        // Transition posée avant le retrait de translate : le retour s'anime.
        popup.style.transition = RETOUR;
        contenu.style.transition = ''; // rend à la feuille sa transition de max-height
        if (assez) {
          this.dispatchEvent(new CustomEvent('glisser-fiche', {
            bubbles: true,
            detail: { sens: dy > 0 ? 'bas' : 'haut', loin: distance > SEUIL_LOIN * hauteur },
          }));
        }
        popup.style.translate = '';
        contenu.style.maxHeight = ''; // la classe reprend la main, la transition finit le mouvement
        setTimeout(() => { popup.style.transition = ''; }, 250);
      };

      bouton.addEventListener('pointerdown', (e) => {
        this.glisse = false;
        if (!e.isPrimary || e.button !== 0) return;
        const contenu = this.closest('.maplibregl-popup-content');
        const popup = contenu && contenu.closest('.maplibregl-popup');
        if (!popup) return;
        bouton.setPointerCapture(e.pointerId);
        popup.style.transition = 'none';
        contenu.style.transition = 'none';
        geste = {
          popup, contenu, y: e.clientY, t: e.timeStamp, hauteur: contenu.offsetHeight, dy: 0,
          reduite: this.hasAttribute('reduite'), plein: null,
        };
      });
      bouton.addEventListener('pointermove', (e) => {
        if (!geste) return;
        geste.dy = e.clientY - geste.y;
        // Vers le bas la feuille descend avec le doigt ; vers le haut, depuis la
        // fiche réduite, elle grandit avec lui jusqu'à sa hauteur dépliée.
        if (geste.dy > 0 || !geste.reduite) {
          geste.popup.style.translate = `0 ${Math.max(geste.dy, 0)}px`;
          geste.contenu.style.maxHeight = '';
        } else {
          geste.plein ??= hauteurDepliee(geste.contenu);
          geste.popup.style.translate = '';
          geste.contenu.style.maxHeight = `${Math.min(geste.hauteur - geste.dy, geste.plein)}px`;
        }
      });
      bouton.addEventListener('pointerup', (e) => terminer(e, true));
      bouton.addEventListener('pointercancel', (e) => terminer(e, false));
    }

    attributeChangedCallback() {
      this.afficher();
    }

    // Même rendu qu'avant : état déplié par défaut (attribut absent).
    afficher() {
      const bouton = this.querySelector('button');
      if (!bouton) return; // avant connectedCallback, à la mise à niveau
      const reduite = this.hasAttribute('reduite');
      const texte = reduite ? 'Voir plus' : 'Voir moins';
      bouton.setAttribute('aria-expanded', String(!reduite));
      bouton.setAttribute('aria-label', `${texte} d’informations`);
      const mot = bouton.querySelector('.poignee-texte');
      if (mot) mot.textContent = texte;
    }
  });
}
