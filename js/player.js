import { h, tabs, dialog } from './ui.js';
import { DISPOSITIONS, NOTES, NOTE_CLASS } from './config.js';
import * as data from './data.js';
import * as images from './images.js';

const memory = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* navigation privée */ } },
};

let root, actions;
let S = null;                 // données communes
let me = null;                // joueur choisi
let ranks = {};               // rang (1 à 5) de chaque disposition adverse
let orders = {};              // classements validés, par équipe
let drafts = {};              // classements en cours, par équipe
let plans = null;             // images présentes sur le serveur
let screen = 'sheet';
const at = { team: 1, slot: 0, tab: 'list', layout: 'A' };
let lastRated = null;
let saveState = 'saved';
let showStatus = () => {};

export async function mountPlayer(container, callbacks) {
  root = container;
  actions = callbacks;
  screen = 'sheet';
  data.watchSaves(state => { saveState = state; showStatus(); });
  await load();
}

export async function refresh() {
  if (!root?.querySelector('.phone') || data.hasPending() || document.querySelector('dialog[open]')) return;
  try {
    await fetchData();
    const scroll = root.querySelector('.scroll')?.scrollTop || 0;
    render();
    const el = root.querySelector('.scroll');
    if (el) el.scrollTop = scroll;
  } catch (e) { console.error(e); }
}

async function fetchData() {
  S = await data.loadAll();
  me = S.players.find(p => String(p.id) === memory.get('joueur')) || null;
  if (me) {
    const aide = await data.loadAide(me.id);
    ranks = aide.ranks;
    orders = aide.orders;
  }
  plans = await images.listImages().catch(() => plans);
}

async function load() {
  root.replaceChildren(h('p', { class: 'loading' }, 'Chargement…'));
  try {
    await data.flush();
    await fetchData();
    if (me) start(); else render();
  } catch (e) {
    console.error(e);
    root.replaceChildren(h('div', { class: 'login' },
      h('p', { class: 'error', role: 'alert' }, 'Impossible de charger les données. Vérifie la connexion internet.'),
      h('button', { type: 'button', class: 'primary', onClick: load }, 'Réessayer')));
  }
}

/* ---------- aides ---------- */
const teamOf = id => S.teams.find(t => t.id === id);
const teamLabel = t => t.name.trim() || `Équipe de la ronde ${t.id}`;
const opponentsOf = id => S.opponents.filter(o => o.team_id === id);
const oppName = o => o.name.trim() || `Adversaire ${o.slot}`;
const playerName = p => p.name.trim() || `Joueur ${p.slot}`;
const dispName = code => DISPOSITIONS.find(d => d[0] === code)?.[1] || '';
const noteOf = o => S.ratings.find(r => r.player_id === me.id && r.opponent_id === o.id)?.note;
const countFor = id => opponentsOf(id).filter(o => noteOf(o)).length;
const mission = (own, enemy) => S.missions.find(m => m.own === own && m.enemy === enemy);
const ordinal = n => (n === 1 ? '1re' : `${n}e`);
const ranksComplete = () => DISPOSITIONS.every(([code]) => ranks[code]);

// classement d'une équipe : celui validé, sinon le brouillon, sinon l'ordre de saisie
function orderFor(teamId) {
  const ids = opponentsOf(teamId).map(o => o.id);
  const saved = (orders[teamId] || drafts[teamId] || []).filter(id => ids.includes(id));
  return [...saved, ...ids.filter(id => !saved.includes(id))];
}

function aideFor(o) {
  if (!ranksComplete() || !orders[o.team_id] || !o.disposition) return null;
  const a = ranks[o.disposition];
  const b = orderFor(o.team_id).indexOf(o.id) + 1;
  const sum = a + b;
  const note = sum <= 3 ? '++' : sum <= 5 ? '+' : sum <= 7 ? '=' : sum <= 9 ? '-' : '--';
  return { note, why: `disposition ${ordinal(a)}, adversaire ${ordinal(b)}` };
}

/* ---------- navigation ---------- */
function start() {
  const saved = Number(memory.get('ronde'));
  openTeam(S.teams.some(t => t.id === saved) ? saved : 1);
}
function openTeam(id) {
  at.team = id;
  memory.set('ronde', String(id));
  const free = opponentsOf(id).findIndex(o => !noteOf(o));
  openSheet(free < 0 ? 0 : free);
}
function openSheet(slot) {
  at.slot = slot; at.tab = 'list'; at.layout = 'A';
  screen = 'sheet';
  render();
}
function show(name) { screen = name; render(); }

function render() {
  showStatus = () => {};
  if (!me) return root.replaceChildren(namesScreen());
  const view = { sheet: sheetScreen, summary: summaryScreen, disp: dispScreen, ladder: ladderScreen }[screen];
  root.replaceChildren(view());
  showStatus();
}

function namesScreen() {
  return h('div', { class: 'phone' }, h('div', { class: 'scroll names' },
    h('h1', {}, 'Qui es-tu ?'),
    S.players.map(p => h('button', { type: 'button', class: 'name', onClick: async () => {
      memory.set('joueur', String(p.id));
      await load();
    } }, playerName(p))),
    h('button', { type: 'button', class: 'secondary', onClick: actions.coach }, 'Espace coach')));
}

function head(title, subtitle, button, extra) {
  return h('header', { class: 'phone-head' },
    // toujours visible : évite de remplir la matrice d'un autre joueur
    h('div', { class: 'owner' }, 'Matrice de ', h('strong', {}, playerName(me))),
    h('div', { class: 'row' },
      h('div', { class: 'titles' }, h('h1', {}, title), h('div', {}, subtitle)),
      button),
    extra);
}
const backButton = () => h('button', { type: 'button', class: 'ghost', onClick: () => show('sheet') }, 'Retour');

// message flottant, pour les écrans sans zone de notes
function floatingStatus() {
  const el = h('div', { class: 'status', role: 'status' });
  showStatus = () => {
    el.className = `status ${saveState}`;
    el.replaceChildren(...(saveState === 'error'
      ? [h('span', {}, 'Non enregistré : pas de réseau.', h('button', { type: 'button', onClick: data.flush }, 'Réessayer'))]
      : saveState === 'saving' ? ['Enregistrement…'] : []));
  };
  return el;
}

/* ---------- fiche adversaire ---------- */
function sheetScreen() {
  const team = teamOf(at.team);
  const opps = opponentsOf(at.team);
  const o = opps[at.slot] || opps[0];

  const count = h('div', {});
  const strip = h('div', { class: 'strip' });
  const bottom = h('div', { class: 'rating' });
  const status = h('div', { class: 'savline', role: 'status' });
  const aideLine = h('div', { class: 'aide' });
  const buttons = NOTES.map(n => h('button', { type: 'button', class: `rate r${NOTE_CLASS[n].slice(1)}`,
    'aria-label': `Noter ${n}`, onClick: () => rate(o, n) }, n));
  bottom.append(status, aideLine, h('div', { class: 'picker' }, buttons));

  function paint() {
    count.textContent = `Ronde ${team.id}, ${countFor(team.id)} ${countFor(team.id) > 1 ? 'notes' : 'note'} sur 6`;
    strip.replaceChildren(...opps.map((x, i) => {
      const note = noteOf(x);
      return h('button', { type: 'button', class: `chip ${NOTE_CLASS[note] || 'free'}`, 'aria-current': i === at.slot ? 'true' : null,
        onClick: () => openSheet(i) }, h('span', {}, oppName(x)), h('strong', {}, note || ''));
    }));
    const current = noteOf(o);
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(NOTES[i] === current)));
    const aide = aideFor(o);
    aideLine.replaceChildren(aide
      ? h('span', {}, 'Aide : ', h('strong', {}, aide.note), ` (${aide.why})`)
      : ranksComplete() && orders[at.team]
        ? h('span', { class: 'muted' }, 'Pas d’aide : disposition adverse inconnue')
        : h('button', { type: 'button', class: 'secondary', onClick: startAide }, 'M’aider'));
  }
  showStatus = () => {
    status.className = `savline ${saveState}`;
    status.replaceChildren(...(saveState === 'error'
      ? [h('strong', {}, 'Note non enregistrée : pas de réseau.'), h('button', { type: 'button', onClick: data.flush }, 'Réessayer')]
      : saveState === 'saving' ? ['Enregistrement…']
        : lastRated === o.id ? ['Note enregistrée'] : []));
  };
  function rate(opp, note) {
    const row = S.ratings.find(r => r.player_id === me.id && r.opponent_id === opp.id);
    if (row) row.note = note; else S.ratings.push({ player_id: me.id, opponent_id: opp.id, note });
    lastRated = opp.id;
    const player = me.id;
    data.queueSave(`note:${player}:${opp.id}`, { note }, p => data.setRating(player, opp.id, p.note), 0);
    paint();
  }
  paint();

  const body = h('div', { class: 'content' });
  const paintBody = () => body.replaceChildren(...[tabContent(o, paintBody)].flat());
  const switcher = h('div', {});
  const paintTabs = () => switcher.replaceChildren(tabs([['list', 'Liste'], ['missions', 'Missions'], ['plans', 'Plans']], at.tab,
    k => { at.tab = k; paintTabs(); paintBody(); }, 'tabs seg'));
  paintTabs();
  paintBody();

  return h('div', { class: 'phone' },
    head(teamLabel(team), count, h('button', { type: 'button', class: 'ghost', onClick: openMenu }, 'Menu'), strip),
    h('div', { class: 'scroll' },
      h('div', { class: 'who' },
        h('h2', {}, oppName(o)),
        h('div', {}, [o.faction, dispName(o.disposition)].filter(Boolean).join(', ')),
        h('div', { class: 'muted' }, [o.det1, o.det2, o.det3].filter(Boolean).join(', '))),
      switcher, body),
    bottom);
}

function tabContent(o, repaint) {
  if (at.tab === 'list') {
    return h('div', { class: 'card list' }, o.army_list.trim() ? o.army_list : 'Liste pas encore saisie par le coach.');
  }
  if (!me.disposition || !o.disposition) {
    return h('div', { class: 'card muted' }, !me.disposition
      ? 'Ta disposition n’est pas renseignée. Demande au coach de la saisir.'
      : 'La disposition de cet adversaire n’est pas encore saisie.');
  }
  if (at.tab === 'missions') {
    const card = (title, m) => h('div', { class: 'card' }, h('div', { class: 'muted' }, title),
      h('h3', {}, m?.name || 'Mission non renseignée'), h('div', { class: 'list' }, m?.rules || ''));
    return [card('Ta mission', mission(me.disposition, o.disposition)), card('Sa mission', mission(o.disposition, me.disposition))];
  }
  return [
    tabs(images.LAYOUTS.map(l => [l, `Plan ${l}`]), at.layout, l => { at.layout = l; repaint(); }, 'tabs seg'),
    planImage(me.disposition, o.disposition, at.layout),
  ];
}

function planImage(mine, theirs, layout) {
  const key = images.imageKey(mine, theirs, layout);
  const box = h('div', { class: 'plan' });
  if (!plans) box.append('Plans indisponibles : pas de réseau.');
  else if (!plans.has(key)) box.append(`Image manquante : ${key}.`);
  else {
    box.append('Chargement du plan…');
    images.imageUrl(key, plans.get(key)).then(src => box.replaceChildren(
      h('button', { type: 'button', 'aria-label': 'Agrandir le plan', onClick: () => zoom(src) },
        h('img', { src, alt: `Plan ${layout}` })),
      h('div', { class: 'muted' }, 'Touche le plan pour l’agrandir')))
      .catch(e => { console.error(e); box.replaceChildren('Plan indisponible : pas de réseau.'); });
  }
  return box;
}

// plein écran : le plan est affiché en grand et se parcourt au doigt
function zoom(src) {
  const d = dialog([
    h('button', { type: 'button', class: 'secondary', onClick: () => d.close() }, 'Fermer le plan'),
    h('div', { class: 'pan' }, h('img', { src, alt: 'Plan agrandi' })),
  ]);
  d.className = 'full';
}

/* ---------- menu et résumé ---------- */
function openMenu() {
  const go = fn => () => { d.close(); fn(); };
  const d = dialog([
    S.teams.map(t => h('button', { type: 'button', class: 'entry', 'aria-current': t.id === at.team ? 'true' : null,
      onClick: go(() => openTeam(t.id)) }, h('span', {}, `Ronde ${t.id}, ${teamLabel(t)}`), h('span', {}, `${countFor(t.id)} / 6`))),
    h('button', { type: 'button', class: 'secondary', onClick: go(() => show('summary')) }, 'Résumé de cette équipe'),
    h('button', { type: 'button', class: 'secondary', onClick: go(startAide) }, 'M’aider à noter'),
    h('button', { type: 'button', class: 'secondary', onClick: go(() => { memory.set('joueur', null); me = null; drafts = {}; render(); }) }, 'Changer de joueur'),
    h('button', { type: 'button', class: 'secondary', onClick: go(actions.coach) }, 'Espace coach'),
    h('button', { type: 'button', class: 'secondary', onClick: go(actions.signOut) }, 'Se déconnecter'),
    h('button', { type: 'button', class: 'primary', onClick: go(() => {}) }, 'Fermer'),
  ].flat());
}

function summaryScreen() {
  return h('div', { class: 'phone' },
    head('Résumé', teamLabel(teamOf(at.team)), backButton()),
    floatingStatus(),
    h('div', { class: 'scroll' }, opponentsOf(at.team).map((o, i) => {
      const note = noteOf(o);
      return h('button', { type: 'button', class: 'entry', onClick: () => openSheet(i) },
        h('span', {}, h('strong', {}, oppName(o)),
          h('small', {}, [o.faction, dispName(o.disposition)].filter(Boolean).join(', '))),
        h('span', { class: `badge ${NOTE_CLASS[note] || ''}` }, note || '?'));
    })));
}

/* ---------- aide au classement ---------- */
function startAide() { show(ranksComplete() ? 'ladder' : 'disp'); }

function saveRanks() {
  const player = me.id;
  data.queueSave(`rangs:${player}`, { ranks: { ...ranks } }, p => data.saveDispositionRanks(player, p.ranks), 0);
}
function saveOrder(teamId, ids) {
  const player = me.id;
  orders[teamId] = ids;
  data.queueSave(`ordre:${player}:${teamId}`, { ids }, p => data.saveOrder(player, teamId, p.ids), 0);
}

function dispScreen() {
  const open = new Set();
  const list = h('div', { class: 'scroll' });
  const next = h('button', { type: 'button', class: 'primary', onClick: () => ranksComplete() && show('ladder') });

  function setRank(code, value) {
    const old = ranks[code];
    // choisir un rang déjà pris échange les deux
    const other = Object.keys(ranks).find(k => ranks[k] === value && k !== code);
    if (value) {
      if (other) { if (old) ranks[other] = old; else delete ranks[other]; }
      ranks[code] = value;
    } else delete ranks[code];
    saveRanks();
    paint();
  }
  function paint() {
    const scroll = list.scrollTop;
    list.replaceChildren(
      h('p', {}, 'Donne un rang à chacune : 1 pour la plus souhaitée, 5 pour la moins souhaitée. Choisir un rang déjà pris échange les deux.'),
      ...DISPOSITIONS.map(([code, label]) => {
        const mine = me.disposition && mission(me.disposition, code);
        const theirs = me.disposition && mission(code, me.disposition);
        const select = h('select', { value: ranks[code] || '', 'aria-label': `Rang de ${label}`,
          onChange: e => setRank(code, Number(e.target.value)) },
          h('option', { value: '' }, '–'), [1, 2, 3, 4, 5].map(n => h('option', { value: n }, n)));
        return h('div', { class: 'card disp' },
          h('div', { class: 'row' }, select, h('h3', {}, label)),
          mine ? [
            h('div', {}, 'Ta mission : ', h('strong', {}, mine.name), h('br'), 'La sienne : ', h('strong', {}, theirs.name)),
            h('div', { class: 'small-buttons' },
              h('button', { type: 'button', class: 'secondary', onClick: () => { open.has(code) ? open.delete(code) : open.add(code); paint(); } }, 'Textes'),
              images.LAYOUTS.map(l => h('button', { type: 'button', class: 'secondary', onClick: () => showPlan(code, l) }, `Plan ${l}`))),
            open.has(code) && h('div', { class: 'list' }, h('strong', {}, mine.name), '\n', mine.rules, '\n\n', h('strong', {}, theirs.name), '\n', theirs.rules),
          ] : h('div', { class: 'muted' }, 'Ta disposition n’est pas renseignée : missions et plans indisponibles.'));
      }));
    list.scrollTop = scroll;
    const left = DISPOSITIONS.filter(([code]) => !ranks[code]).length;
    next.disabled = left > 0;
    next.textContent = left ? `Encore ${left} à classer` : 'Continuer';
  }
  function showPlan(code, layout) {
    const d = dialog([
      h('button', { type: 'button', class: 'secondary', onClick: () => d.close() }, 'Fermer le plan'),
      h('div', { class: 'pan' }, planImage(me.disposition, code, layout)),
    ]);
    d.className = 'full';
  }
  paint();
  return h('div', { class: 'phone' },
    head('Les dispositions adverses', 'Une fois pour tout le tournoi', backButton()),
    floatingStatus(), list, h('div', { class: 'bar' }, next));
}

function ladderScreen() {
  const teamId = at.team;
  const opps = opponentsOf(teamId);
  const list = h('div', { class: 'ladder' });
  const validate = h('button', { type: 'button', class: 'primary', onClick: () => {
    saveOrder(teamId, current());
    delete drafts[teamId];
    show('sheet');
  } }, orders[teamId] ? 'Revenir à la fiche' : 'Valider mon classement');

  const current = () => [...list.children].map(r => Number(r.dataset.id));
  const renumber = () => [...list.children].forEach((r, i) => { r.querySelector('.num').textContent = i + 1; });
  // après validation, chaque changement est enregistré ; avant, il reste un brouillon
  function changed() {
    renumber();
    if (orders[teamId]) saveOrder(teamId, current());
    else drafts[teamId] = current();
  }
  function move(row, step) {
    const to = [...list.children].indexOf(row) + step;
    if (to < 0 || to >= list.children.length) return;
    if (step < 0) list.insertBefore(row, list.children[to]);
    else list.insertBefore(list.children[to], row);
    changed();
  }
  function drag(row, handle, start) {
    start.preventDefault();
    handle.setPointerCapture(start.pointerId);
    row.classList.add('dragged');
    const before = current().join();
    const onMove = e => {
      const others = [...list.children].filter(r => r !== row);
      const next = others.find(r => { const b = r.getBoundingClientRect(); return e.clientY < b.top + b.height / 2; });
      const to = next ? others.indexOf(next) : others.length;
      if (to !== [...list.children].indexOf(row)) {
        // on déplace les voisins, pas la ligne tenue : la déplacer ferait perdre le doigt
        others.slice(0, to).forEach(r => list.insertBefore(r, row));
        others.slice(to).reverse().forEach(r => list.insertBefore(r, row.nextSibling));
        renumber();
      }
    };
    const end = () => {
      row.classList.remove('dragged');
      handle.removeEventListener('pointermove', onMove);
      if (current().join() !== before) changed();
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', end, { once: true });
    handle.addEventListener('pointercancel', end, { once: true });
  }
  function peek(o) {
    const d = dialog([
      h('h2', {}, oppName(o)),
      h('div', { class: 'list scrollbox' }, o.army_list.trim() ? o.army_list : 'Liste pas encore saisie par le coach.'),
      h('button', { type: 'button', class: 'primary', onClick: () => d.close() }, 'Fermer'),
    ]);
  }

  list.append(...orderFor(teamId).map(id => {
    const o = opps.find(x => x.id === id);
    const handle = h('div', { class: 'handle', 'aria-hidden': 'true' }, '≡');
    const row = h('div', { class: 'rung', 'data-id': id },
      handle, h('div', { class: 'num' }),
      h('button', { type: 'button', class: 'see', onClick: () => peek(o) },
        h('strong', {}, oppName(o)), h('small', {}, o.faction)),
      h('button', { type: 'button', class: 'arrow', 'aria-label': `Monter ${oppName(o)}`, onClick: () => move(row, -1) }, '↑'),
      h('button', { type: 'button', class: 'arrow', 'aria-label': `Descendre ${oppName(o)}`, onClick: () => move(row, 1) }, '↓'));
    handle.addEventListener('pointerdown', e => drag(row, handle, e));
    return row;
  }));
  renumber();

  return h('div', { class: 'phone' },
    head('Mon classement', teamLabel(teamOf(teamId)), backButton()),
    floatingStatus(),
    h('div', { class: 'scroll' },
      h('p', {}, 'Fais glisser par la poignée. En haut : celui que tu préfères affronter. Touche un nom pour voir sa liste.'),
      list),
    h('div', { class: 'bar' },
      h('button', { type: 'button', class: 'secondary', onClick: () => show('disp') }, 'Dispositions'),
      validate));
}
