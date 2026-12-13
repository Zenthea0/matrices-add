import { h, field } from './ui.js';
import * as data from './data.js';
import { mountCoach, refresh as refreshCoach } from './coach.js';
import { mountPlayer, refresh as refreshPlayer } from './player.js';
import { clearImageCache } from './images.js';

const root = document.getElementById('app');
let inside = false;

function login() {
  inside = false;
  const msg = h('p', { class: 'error', role: 'alert' });
  const code = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const btn = h('button', { type: 'submit', class: 'primary' }, 'Entrer');
  root.replaceChildren(h('form', { class: 'login', onSubmit: async e => {
    e.preventDefault();
    btn.disabled = true; msg.textContent = '';
    const { error } = await data.signIn(code.value.trim());
    btn.disabled = false;
    if (!error) return enter();
    msg.textContent = error.status === 400 ? 'Code incorrect.' : 'Connexion impossible. Vérifie le réseau et réessaie.';
  } }, h('h1', {}, 'Matrices AdD'), field('Code d’équipe', code), btn, msg));
  code.focus();
}

async function signOut() {
  await data.flush();
  if (data.hasPending() && !confirm('Des modifications ne sont pas enregistrées. Se déconnecter quand même ?')) return;
  data.dropPending();
  await clearImageCache();
  await data.signOut();
  login();
}

// l'espace ouvert en dernier (joueur ou coach) est retrouvé au prochain lancement
function enter(space) {
  inside = true;
  try {
    if (space) localStorage.setItem('espace', space);
    else space = localStorage.getItem('espace');
  } catch { /* navigation privée */ }
  if (space === 'coach') mountCoach(root, signOut, () => enter('joueur'));
  else mountPlayer(root, { signOut, coach: () => enter('coach') });
}

window.addEventListener('beforeunload', e => { if (data.hasPending()) e.preventDefault(); });
window.addEventListener('online', () => data.flush());
document.addEventListener('visibilitychange', () => {
  if (!inside) return;
  if (document.visibilityState === 'visible') { refreshCoach(); refreshPlayer(); } else data.flush();
});
data.db.auth.onAuthStateChange(event => { if (event === 'SIGNED_OUT' && inside) login(); });

(await data.hasSession()) ? enter() : login();
