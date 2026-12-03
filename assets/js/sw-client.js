// sw-client.js — enregistrement du service worker, côté page.
//
// Extrait des deux <script> inline qui vivaient dans index.html et dans
// chaque page sortie : ils portaient la MÊME logique dupliquée, et surtout
// du code inline interdit toute CSP stricte (il aurait fallu autoriser
// 'unsafe-inline' pour les scripts, ce qui vide la protection de son sens,
// ou maintenir des hachages à la main — intenable sans étape de build).

// Vite transforme les fichiers à la volée : un service worker qui sert des
// ressources déjà transformées d'une session précédente (HTML avec
// html-proxy, modules réécrits) casse le chargement. On le détecte par la
// présence de /@vite/client, injecté par Vite dans chaque page, et on
// désenregistre alors tout SW résiduel. En production (GitHub Pages) ou
// derrière un serveur statique simple, l'enregistrement se fait normalement.
function servieParVite() {
  return Array.from(document.querySelectorAll('script[src]'))
    .some((s) => (s.getAttribute('src') || '').includes('/@vite/'));
}

// Bandeau « Nouvelle version disponible ». Affiché seulement quand une nouvelle
// version est détectée (jamais à chaque chargement), et il reste jusqu'au
// clic : un toast qui s'efface se rate en quelques secondes. Un seul bandeau,
// même si plusieurs signaux arrivent. Le texte est posé après l'insertion :
// un lecteur d'écran annonce le contenu d'une zone role="status" qui change,
// et ignore une zone déjà remplie à son apparition.
function afficherBandeauMaj() {
  if (document.querySelector('.bandeau-maj')) return;
  const bandeau = document.createElement('div');
  bandeau.className = 'bandeau-maj';
  bandeau.setAttribute('role', 'region');
  bandeau.setAttribute('aria-label', 'Mise à jour du site');
  const message = document.createElement('p');
  message.setAttribute('role', 'status');
  const bouton = document.createElement('button');
  bouton.type = 'button';
  bouton.textContent = 'Recharger';
  bouton.addEventListener('click', () => window.location.reload());
  bandeau.append(message, bouton);
  document.body.prepend(bandeau);
  message.textContent = 'Nouvelle version disponible.';
}

// Trois signaux, pour deux sortes de mises à jour :
// - sw.js a changé (updatefound, puis controllerchange quand le nouveau worker
//   prend la main) : la page tourne sur du code que l'ancien worker avait servi ;
// - un fichier du site a changé alors que sw.js est identique, le cas d'un
//   déploiement ordinaire : le worker le détecte en revalidant et prévient les
//   pages par message (voir prevenirPages dans sw.js).
// controllerchange se déclenche aussi à la toute première prise de contrôle,
// qui n'est pas une mise à jour : on l'ignore tant que la page n'avait pas de
// worker. Écouteurs posés tout de suite, pas à load : un worker déjà actif peut
// envoyer son message pendant le chargement.
function surveillerMisesAJour() {
  let etaitControlee = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (etaitControlee) afficherBandeauMaj();
    etaitControlee = true;
  });
  navigator.serviceWorker.addEventListener('message', (evenement) => {
    if (evenement.data && evenement.data.type === 'contenu-modifie') afficherBandeauMaj();
  });
}

export function enregistrerServiceWorker(chemin, options) {
  if (!('serviceWorker' in navigator)) return;
  if (servieParVite()) {
    navigator.serviceWorker.getRegistrations()
      .then((regs) => regs.forEach((r) => r.unregister()));
    return;
  }
  surveillerMisesAJour();
  // Une fois la page chargée et au repos, le worker complète le cache du lieu
  // affiché (message « page-chargee », voir sw.js). Au repos : il télécharge
  // alors ce que la page n'a pas pris, sans lui faire concurrence.
  const signalerPageChargee = () => navigator.serviceWorker.ready
    .then((registration) => registration.active && registration.active.postMessage({ type: 'page-chargee' }))
    .catch(() => {});
  const auRepos = () => (window.requestIdleCallback
    ? window.requestIdleCallback(signalerPageChargee, { timeout: 8000 })
    : setTimeout(signalerPageChargee, 3000));
  // Enregistré après l'événement load : l'installation télécharge la coquille
  // (et, pour un lieu ouvert, ses fichiers), qui n'a pas à se disputer le
  // réseau avec le démarrage de la page. load n'attend ni le style ni les
  // tuiles du fond de carte, qui viennent de fetch.
  const enregistrer = () => navigator.serviceWorker.register(chemin, options).then((registration) => {
    // Le navigateur ne revérifie sw.js que de temps en temps de lui-même
    // (mécanisme interne, hors du contrôle de cette page) : sans cet appel,
    // une mise à jour déployée pouvait mettre longtemps à être détectée,
    // même en rechargeant normalement (pas un hard refresh). skipWaiting +
    // clients.claim (déjà dans sw.js) prennent le relais dès que le
    // navigateur DÉTECTE la nouvelle version ; il ne restait qu'à
    // déclencher cette détection plus tôt, pas à changer ce qui se passe
    // une fois détectée.
    registration.update();
    auRepos();
    // Un nouveau worker en cours d'installation alors que la page est déjà
    // contrôlée est une mise à jour ; à la toute première installation il n'y
    // a pas de contrôleur, donc pas de bandeau. L'état est lu ici, à
    // updatefound, et non à « installed » : WebKit fait déjà du nouveau worker
    // le contrôleur à ce moment-là, même pour la première installation.
    registration.addEventListener('updatefound', () => {
      const nouveau = registration.installing;
      const miseAJour = Boolean(navigator.serviceWorker.controller);
      if (!nouveau || !miseAJour) return;
      nouveau.addEventListener('statechange', () => {
        if (nouveau.state === 'installed') afficherBandeauMaj();
      });
    });
    // Revérifie aussi au retour sur l'onglet : ce site se prépare parfois la
    // veille et se rouvre plusieurs jours après, au pied d'une falaise —
    // sans ça, un déploiement survenu entre-temps n'était détecté qu'à la
    // prochaine fermeture/réouverture complète du navigateur.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') registration.update();
    });
  });
  if (document.readyState === 'complete') enregistrer();
  else window.addEventListener('load', enregistrer, { once: true });
}
