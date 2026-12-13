import { SUPABASE_URL, SUPABASE_KEY, TEAM_EMAIL } from './config.js';

export const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

function check({ data, error }) {
  if (error) throw error;
  return data;
}

export async function signIn(code) {
  return db.auth.signInWithPassword({ email: TEAM_EMAIL, password: code });
}
export async function hasSession() {
  return Boolean((await db.auth.getSession()).data.session);
}
export async function signOut() {
  await db.auth.signOut({ scope: 'local' });
}

export async function loadAll() {
  const [players, teams, opponents, ratings, missions] = await Promise.all([
    db.from('players').select('*').order('slot'),
    db.from('teams').select('*').order('id'),
    db.from('opponents').select('*').order('team_id').order('slot'),
    db.from('ratings').select('player_id,opponent_id,note'),
    db.from('missions').select('*'),
  ]).then(all => all.map(check));
  return { players, teams, opponents, ratings, missions };
}

export async function updateRow(table, match, patch) {
  const rows = check(await db.from(table).update(patch).match(match).select());
  if (!rows.length) throw new Error('Ligne introuvable');
  return rows[0];
}
export async function insertRow(table, row) {
  return check(await db.from(table).insert(row).select())[0];
}
export async function setRating(player_id, opponent_id, note) {
  check(await db.from('ratings').upsert(
    { player_id, opponent_id, note, updated_at: new Date().toISOString() },
    { onConflict: 'player_id,opponent_id' }));
}
export async function loadAide(player_id) {
  const [prefs, lists] = await Promise.all([
    db.from('player_prefs').select('disposition_ranks').eq('player_id', player_id),
    db.from('opponent_ranks').select('team_id,ordering').eq('player_id', player_id),
  ]).then(all => all.map(check));
  return {
    ranks: { ...prefs[0]?.disposition_ranks },
    orders: Object.fromEntries(lists.map(r => [r.team_id, r.ordering])),
  };
}
export async function saveDispositionRanks(player_id, disposition_ranks) {
  check(await db.from('player_prefs').upsert({ player_id, disposition_ranks }, { onConflict: 'player_id' }));
}
export async function saveOrder(player_id, team_id, ordering) {
  check(await db.from('opponent_ranks').upsert({ player_id, team_id, ordering }, { onConflict: 'player_id,team_id' }));
}
export async function deletePlayer(id) {
  check(await db.from('players').delete().eq('id', id));
}
export async function purgeTournament() {
  check(await db.rpc('purge_tournament'));
}

/* Enregistrement automatique : les modifications en attente sont regroupées par ligne,
   envoyées l'une après l'autre, et conservées tant que l'envoi échoue. */
const pending = new Map();
let timer = null;
let running = null;
let failed = false;
let onStatus = () => {};

export function watchSaves(fn) { onStatus = fn; report(); }
export function hasPending() { return pending.size > 0 || running !== null; }
function report() {
  onStatus(failed ? 'error' : hasPending() ? 'saving' : 'saved');
}

export function queueSave(key, patch, send, delay = 700) {
  const prev = pending.get(key);
  pending.set(key, { patch: { ...prev?.patch, ...patch }, send });
  clearTimeout(timer);
  timer = setTimeout(flush, delay);
  report();
}

export function flush() {
  clearTimeout(timer);
  if (running) return running.then(() => (pending.size && !failed ? flush() : undefined));
  if (!pending.size) return Promise.resolve();
  running = (async () => {
    failed = false;
    for (const [key, job] of [...pending]) {
      pending.delete(key);
      try {
        await job.send(job.patch);
      } catch (e) {
        console.error(e);
        if (e?.code === '23503') continue;   // le joueur ou l'équipe n'existe plus : rien à conserver
        const newer = pending.get(key);
        pending.set(key, { patch: { ...job.patch, ...newer?.patch }, send: newer?.send || job.send });
        failed = true;
      }
    }
  })().finally(() => {
    running = null;
    report();
    if (pending.size && !failed) timer = setTimeout(flush, 300);
  });
  report();
  return running;
}

export function dropPending() {
  pending.clear();
  clearTimeout(timer);
  failed = false;
  report();
}
