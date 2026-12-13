import { h, field, tabs, dialog } from './ui.js';
import { DISPOSITIONS, NOTES, NOTE_CLASS } from './config.js';
import * as data from './data.js';
import * as images from './images.js';

const VIEWS = [
  ['progress', 'Avancement'], ['matrix', 'Matrices'], ['teams', 'Adversaires'],
  ['missions', 'Missions'], ['images', 'Images'], ['squad', 'Équipe AdD'], ['purge', 'Purge'],
];
const where = { view: 'progress', team: 1, slot: 1, mine: 'PT', theirs: 'PT' };
let S = null;          // données chargées
let main = null;       // zone de contenu
let nav = null;
let token = 0;

export function mountCoach(root, onSignOut, onPlayer) {
  main = h('main', {});
  nav = h('nav', { 'aria-label': 'Rubriques' });
  const status = h('div', { class: 'status', role: 'status' });
  data.watchSaves(state => {
    status.className = `status ${state}`;
    status.replaceChildren(state === 'error'
      ? h('span', {}, 'Non enregistré : pas de réseau. ', h('button', { type: 'button', onClick: data.flush }, 'Réessayer'))
      : state === 'saving' ? 'Enregistrement…' : '');
  });
  root.replaceChildren(
    h('header', {}, h('h1', {}, 'Espace coach'),
      h('div', { class: 'links' },
        h('button', { type: 'button', class: 'link', onClick: onPlayer }, 'Vue joueur'),
        h('button', { type: 'button', class: 'link', onClick: onSignOut }, 'Se déconnecter'))),
    nav, status, main);
  go(where.view);
}

export async function refresh() {
  if (main?.isConnected && !data.hasPending() && !document.querySelector('dialog[open]')) await go(where.view, true, true);
}

// quiet : sans écran de chargement ; passive : rafraîchissement non demandé par la personne
async function go(view, quiet, passive) {
  where.view = view;
  const mine = ++token;
  nav.replaceChildren(tabs(VIEWS, view, v => go(v)));
  if (!quiet) main.replaceChildren(h('p', { class: 'loading' }, 'Chargement…'));
  try {
    await data.flush();
    // on ne recharge pas tant que des modifications ne sont pas parties : elles seraient écrasées à l'écran
    if (!data.hasPending() || !S) S = await data.loadAll();
    const content = await RENDER[view]();
    if (mine !== token) return;
    // un rafraîchissement discret ne doit pas interrompre une saisie en cours
    if (passive && main.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    const scroll = quiet ? window.scrollY : 0;
    main.replaceChildren(...[content].flat().filter(Boolean));
    window.scrollTo(0, scroll);
  } catch (e) {
    console.error(e);
    if (mine !== token || quiet) return;
    main.replaceChildren(h('div', { class: 'alert', role: 'alert' },
      h('p', {}, 'Impossible de charger les données. Vérifie la connexion internet.'),
      h('button', { type: 'button', class: 'primary', onClick: () => go(view) }, 'Réessayer')));
  }
}

function redraw() { go(where.view, true); }

/* ---------- aides ---------- */
const teamLabel = t => t.name.trim() || `Équipe de la ronde ${t.id}`;
const opponentsOf = id => S.opponents.filter(o => o.team_id === id);
const oppName = o => o.name.trim() || `Adversaire ${o.slot}`;
const playerName = p => p.name.trim() || `Joueur ${p.slot}`;
// permet de couper « Lord_Vortigern » après le tiret bas plutôt qu’au milieu d’un mot
const breakable = name => name.split('_').flatMap((part, i) => (i ? ['_', h('wbr'), part] : [part]));
const noteOf = (p, o) => S.ratings.find(r => r.player_id === p.id && r.opponent_id === o.id)?.note;
const countFor = (p, teamId) => opponentsOf(teamId).filter(o => noteOf(p, o)).length;
const level = (n, max) => (n * 3 < max ? 'low' : n * 3 <= max * 2 ? 'mid' : 'high');
const rounds = current => S.teams.map(t => [t.id, h('span', {}, h('span', { class: 'long' }, 'Ronde '), h('span', { class: 'short' }, 'R'), t.id)]);

// Champ de saisie enregistré automatiquement.
function bound(row, key, table, match, props = {}, after) {
  const tag = props.tag || 'input';
  const change = e => {
    row[key] = e.target.value;
    data.queueSave(`${table}:${JSON.stringify(match)}`, { [key]: e.target.value },
      patch => data.updateRow(table, match, patch));
    after?.();
  };
  const el = tag === 'select'
    ? h('select', { value: row[key], onChange: e => { change(e); data.flush(); } }, props.options)
    : h(tag, { value: row[key], onInput: change, onBlur: () => data.flush(), autocomplete: 'off', ...props.attrs });
  return el;
}
const dispositionOptions = () => [h('option', { value: '' }, 'Choisir'),
  ...DISPOSITIONS.map(([v, label]) => h('option', { value: v }, label))];

/* ---------- avancement ---------- */
function progressView() {
  const total = S.players.reduce((n, p) => n + S.teams.reduce((m, t) => m + countFor(p, t.id), 0), 0);
  const open = (team) => { where.team = team; go('matrix'); };
  return [
    h('p', {}, `${total} notes sur ${S.players.length * 30}.`),
    h('div', { class: 'progress' },
      h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'Joueur'),
          S.teams.map(t => h('th', {}, h('span', { class: 'long' }, teamLabel(t)), h('span', { class: 'short' }, `R${t.id}`))),
          h('th', {}, 'Total'))),
        h('tbody', {}, S.players.map(p => {
          const counts = S.teams.map(t => countFor(p, t.id));
          const sum = counts.reduce((a, b) => a + b, 0);
          return h('tr', {}, h('th', { scope: 'row' }, breakable(playerName(p))),
            S.teams.map((t, i) => h('td', {}, h('button', {
              type: 'button', class: `cell ${level(counts[i], 6)}`, onClick: () => open(t.id),
              'aria-label': `${playerName(p)} contre ${teamLabel(t)} : ${counts[i]} sur 6`,
            }, `${counts[i]}/6`))),
            h('td', {}, h('span', { class: `cell ${level(sum, 30)}` }, `${sum}/30`)));
        })))),
    h('p', { class: 'muted short-block' }, S.teams.map(t => `R${t.id} : ${teamLabel(t)}`).join(' · ')),
  ];
}

/* ---------- matrices ---------- */
function matrixView() {
  const team = S.teams.find(t => t.id === where.team);
  const opps = opponentsOf(team.id);
  return [
    tabs(rounds(), where.team, id => { where.team = id; redraw(); }, 'tabs sub'),
    h('h2', {}, `Contre ${teamLabel(team)}`),
    h('div', { class: 'matrix' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}), opps.map(o => h('th', {},
        h('div', {}, h('span', { class: 'opp' }, oppName(o)), h('span', { class: 'faction' }, o.faction)))))),
      h('tbody', {}, S.players.map(p => h('tr', {}, h('th', { scope: 'row' }, breakable(playerName(p))),
        opps.map(o => {
          const note = noteOf(p, o);
          return h('td', {}, h('button', {
            type: 'button', class: `note ${NOTE_CLASS[note] || 'none'}`, onClick: () => pickNote(p, o),
            'aria-label': `${playerName(p)} contre ${oppName(o)} : ${note || 'pas de note'}`,
          }, note || ''));
        })))))),
    h('p', { class: 'muted' }, 'Touche une case pour la corriger.'),
  ];
}
function pickNote(p, o) {
  const current = noteOf(p, o);
  const msg = h('p', { class: 'error', role: 'alert' });
  const d = dialog([
    h('p', {}, h('strong', {}, playerName(p)), ` contre ${oppName(o)}`, o.faction ? ` (${o.faction})` : ''),
    h('div', { class: 'picker' }, NOTES.map(n => h('button', {
      type: 'button', class: `note ${NOTE_CLASS[n]}`, 'aria-pressed': String(n === current),
      onClick: async () => {
        msg.textContent = '';
        try { await data.setRating(p.id, o.id, n); d.close(); redraw(); }
        catch (e) { console.error(e); msg.textContent = 'Note non enregistrée : pas de réseau.'; }
      },
    }, n))),
    msg,
    h('button', { type: 'button', class: 'secondary', onClick: () => d.close() }, 'Fermer'),
  ]);
}

/* ---------- équipes adverses ---------- */
function teamsView() {
  const team = S.teams.find(t => t.id === where.team);
  const opps = opponentsOf(team.id);
  const o = opps.find(x => x.slot === where.slot) || opps[0];
  const match = { id: o.id };
  const cards = new Map();
  const paint = x => {
    const [name, state] = cards.get(x.id).children;
    name.textContent = oppName(x);
    state.textContent = x.army_list.trim() ? 'Complet' : 'Liste manquante';
  };
  const list = h('div', { class: 'opplist' }, opps.map(x => {
    const b = h('button', { type: 'button', class: 'oppcard', 'aria-pressed': String(x.id === o.id),
      onClick: () => { where.slot = x.slot; redraw(); } }, h('span', { class: 'opp' }), h('span', { class: 'state' }));
    cards.set(x.id, b);
    paint(x);
    return b;
  }));
  const input = (key, label, props) => field(label, bound(o, key, 'opponents', match, props, () => paint(o)));
  return [
    tabs(rounds(), where.team, id => { where.team = id; where.slot = 1; redraw(); }, 'tabs sub'),
    h('div', { class: 'split' },
      h('div', { class: 'column' },
        field('Nom de l’équipe', bound(team, 'name', 'teams', { id: team.id })),
        list),
      h('div', { class: 'column card' },
        h('div', { class: 'grid3' },
          input('name', 'Pseudo'), input('faction', 'Faction'),
          input('disposition', 'Disposition', { tag: 'select', options: dispositionOptions() }),
          input('det1', 'Détachement 1'), input('det2', 'Détachement 2'), input('det3', 'Détachement 3')),
        input('army_list', 'Liste (colle le texte tel quel)', { tag: 'textarea', attrs: { rows: 18, placeholder: 'Colle ici la liste', spellcheck: 'false' } }))),
  ];
}

/* ---------- missions ---------- */
function missionsView() {
  const m = S.missions.find(x => x.own === where.mine && x.enemy === where.theirs);
  const match = { own: m.own, enemy: m.enemy };
  const pick = (key, label) => h('div', {}, h('div', { class: 'label' }, label),
    tabs(DISPOSITIONS, where[key], v => { where[key] = v; redraw(); }, 'tabs sub wrap'));
  return [
    pick('mine', 'Notre disposition'), pick('theirs', 'La leur'),
    h('div', { class: 'card column' },
      field('Nom de la mission', bound(m, 'name', 'missions', match)),
      field('Texte de la mission', bound(m, 'rules', 'missions', match, { tag: 'textarea', attrs: { rows: 16 } }))),
  ];
}

/* ---------- images ---------- */
let report = null;   // résultat du dernier envoi
async function imagesView() {
  const present = await images.listImages();
  const all = images.PAIRS.flatMap(([a, b]) => images.LAYOUTS.map(l => `${a}_${b}_${l}`));
  const missing = all.filter(k => !present.has(k));
  const input = h('input', { type: 'file', multiple: true, accept: '.zip,image/png,image/jpeg,image/webp', class: 'hidden',
    onChange: e => send([...e.target.files]) });
  const progress = h('p', { role: 'status' });
  const drop = h('div', { class: 'drop',
    onDragover: e => e.preventDefault(),
    onDrop: e => { e.preventDefault(); send([...e.dataTransfer.files]); } },
    h('h2', {}, 'Ajouter ou remplacer des images'),
    h('p', { class: 'muted' }, 'Un zip ou des images. Une image de même nom est remplacée. Exemple de nom : PT_AP_A.png'),
    h('button', { type: 'button', class: 'primary', onClick: () => input.click() }, 'Choisir des fichiers'),
    input, progress);
  async function send(files) {
    if (!files.length || drop.dataset.busy) return;
    drop.dataset.busy = '1';
    progress.textContent = 'Lecture des fichiers…';
    report = await images.uploadFiles(files, (i, n) => { progress.textContent = `Envoi de l’image ${i} sur ${n}…`; });
    redraw();
  }
  const names = ([a, b]) => [a, b].map(c => DISPOSITIONS.find(d => d[0] === c)[1]).join(' contre ');
  const grid = h('div', { class: 'pairs' }, images.PAIRS.map(([a, b]) => h('div', { class: 'card pair' },
    h('h3', { title: names([a, b]) }, `${a} contre ${b}`),
    h('div', { class: 'thumbs' }, images.LAYOUTS.map(l => {
      const key = `${a}_${b}_${l}`;
      if (!present.has(key)) return h('div', { class: 'thumb missing' }, `${l} ?`);
      const img = h('img', { alt: '' });
      const btn = h('button', { type: 'button', class: 'thumb', 'aria-label': `Agrandir ${key}`,
        onClick: () => img.src && zoom(img.src) }, img);
      images.imageUrl(key, present.get(key)).then(u => { img.src = u; }).catch(e => { console.error(e); btn.append(`${l} : erreur`); });
      return btn;
    })))));
  const problems = [
    report?.unknown.length ? `Nom non reconnu, à renommer : ${report.unknown.join(', ')}.` : '',
    report?.failed.length ? `Envoi échoué : ${report.failed.join(', ')}.` : '',
  ].filter(Boolean);
  return [
    drop,
    report && h('p', { role: 'status' }, `${report.sent} image(s) envoyée(s).`),
    problems.length ? h('div', { class: 'alert', role: 'alert' }, problems.map(p => h('p', {}, p))) : null,
    h('h2', { class: missing.length ? 'error' : 'ok' }, `${all.length - missing.length} images sur ${all.length}`),
    missing.length > 0 && missing.length < all.length ? h('p', { class: 'error' }, `Manquantes : ${missing.join(', ')}.`) : null,
    grid,
  ];
}
function zoom(src) {
  const d = dialog(h('button', { type: 'button', class: 'zoom', 'aria-label': 'Fermer l’aperçu', onClick: () => d.close() },
    h('img', { src, alt: 'Plan agrandi' })));
}

/* ---------- équipe AdD ---------- */
async function squadView() {
  // si un remplacement a été interrompu, on recrée la place vide
  for (let slot = 1; slot <= 6; slot++) {
    if (!S.players.some(p => p.slot === slot)) S.players.push(await data.insertRow('players', { slot }));
  }
  S.players.sort((a, b) => a.slot - b.slot);
  return [
    h('div', { class: 'squad' }, S.players.map(p => {
      const match = { id: p.id };
      const title = h('h3', {}, playerName(p));
      const input = (key, label, props) => field(label, bound(p, key, 'players', match, props, () => { title.textContent = playerName(p); }));
      return h('div', { class: 'card player' }, title,
        h('div', { class: 'grid-player' },
          input('name', 'Nom'), input('faction', 'Faction'),
          input('det1', 'Détachement 1'), input('det2', 'Détachement 2'), input('det3', 'Détachement 3'),
          input('disposition', 'Disposition', { tag: 'select', options: dispositionOptions() })),
        h('button', { type: 'button', class: 'secondary', onClick: () => askReplace(p) }, 'Remplacer ce joueur'));
    })),
    h('p', { class: 'muted' }, 'Corriger un nom conserve les notes. « Remplacer » ouvre une matrice vide pour un nouveau joueur.'),
  ];
}
function askReplace(p) {
  const msg = h('p', { class: 'error', role: 'alert' });
  const ok = h('button', { type: 'button', class: 'danger', onClick: async () => {
    ok.disabled = true;
    msg.textContent = '';
    try {
      await data.flush();
      await data.deletePlayer(p.id);
      await data.insertRow('players', { slot: p.slot });
      d.close(); redraw();
    } catch (e) { console.error(e); ok.disabled = false; msg.textContent = 'Échec : pas de réseau. Réessaie.'; }
  } }, 'Remplacer ce joueur');
  const d = dialog([
    h('p', {}, 'Remplacer ', h('strong', {}, playerName(p)), ' ? Ses notes et ses classements seront effacés.'),
    msg, ok,
    h('button', { type: 'button', class: 'secondary', onClick: () => d.close() }, 'Annuler'),
  ]);
}

/* ---------- purge ---------- */
function purgeView() {
  const msg = h('p', { role: 'status' });
  const word = h('input', { autocomplete: 'off', autocapitalize: 'characters', onInput: () => { btn.disabled = !ready(); } });
  const ready = () => word.value.trim().toUpperCase() === 'PURGER';
  const btn = h('button', { type: 'submit', class: 'danger', disabled: true }, 'Purger les données');
  const list = (cls, title, items) => h('div', { class: `card ${cls}` }, h('h2', {}, title), h('ul', {}, items.map(i => h('li', {}, i))));
  return [
    h('div', { class: 'grid2' },
      list('low', 'Sera effacé', ['Toutes les notes', 'Les classements d’aide', 'Les équipes adverses', 'Les listes collées']),
      list('high', 'Sera conservé', ['L’équipe AdD', 'Les images d’agencements', 'Les noms et textes de mission', 'Le code d’équipe'])),
    h('form', { class: 'column', onSubmit: async e => {
      e.preventDefault();
      if (!ready()) return;
      btn.disabled = true;
      msg.className = ''; msg.textContent = 'Purge en cours…';
      try {
        data.dropPending();
        await data.purgeTournament();
        word.value = '';
        msg.className = 'ok'; msg.textContent = 'Données purgées.';
      } catch (err) {
        console.error(err); btn.disabled = false;
        msg.className = 'error'; msg.textContent = 'La purge a échoué. Vérifie la connexion et réessaie.';
      }
    } }, field('La suppression est définitive. Écris PURGER pour confirmer.', word), btn, msg),
  ];
}

const RENDER = {
  progress: progressView, matrix: matrixView, teams: teamsView, missions: missionsView,
  images: imagesView, squad: squadView, purge: purgeView,
};
