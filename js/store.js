// Everything the screens read lives here and in localStorage, so the app opens before the network does.
const read = (k, f) => { try { return JSON.parse(localStorage.getItem(k)) ?? f; } catch { return f; } };
const write = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} };
export const kv = { read, write };

const blank = () => ({ profile: null, months: {} });
export const store = { uid: read('sb:uid', null), ...blank() };
const subs = new Set();
let onOp = () => {};
export const subscribe = f => subs.add(f);
export const setOpHandler = f => { onOp = f; };
const emit = () => subs.forEach(f => f());
const save = () => write('sb:data:' + store.uid, { profile: store.profile, months: store.months });

export const isLocal = () => store.uid === 'local';
export function open(uid) {
  store.uid = uid;
  write('sb:uid', uid);
  Object.assign(store, blank(), read('sb:data:' + uid, {}));
}
if (store.uid) open(store.uid);

export function wipe() {
  if (store.uid) { write('sb:data:' + store.uid, null); write('sb:out:' + store.uid, null); }
  write('sb:draft', null); write('sb:uid', null);
  Object.assign(store, { uid: null }, blank());
}

// Replace local data with what the database says.
export function hydrate(part) {
  const before = JSON.stringify([store.profile, store.months]);
  Object.assign(store, part);
  if (JSON.stringify([store.profile, store.months]) === before) return;
  save(); emit();
}

export const outbox = () => read('sb:out:' + store.uid, []);
export const ack = id => write('sb:out:' + store.uid, outbox().filter(o => o.id !== id));

function commit(ops) {
  for (const op of ops) {
    if (op.k === 'profile') store.profile = { ...store.profile, ...op.v };
    else {
      const m = store.months[op.ym] ||= { entries: {}, received: {} };
      const box = m[op.k] ||= {};
      if (op.v == null) delete box[op.key]; else box[op.key] = op.v;
    }
  }
  save();
  if (!isLocal()) {
    const stamped = ops.map(o => ({ ...o, id: newId() }));
    write('sb:out:' + store.uid, [...outbox(), ...stamped]);
    onOp(stamped);
  }
  emit();
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const setProfile = v => commit([{ k: 'profile', v }]);
export const putEntries = list => commit(list.map(([id, e]) => ({ k: 'entries', ym: e.d.slice(0, 7), key: id, v: e })));
export const dropEntries = list => commit(list.map(([id, e]) => ({ k: 'entries', ym: e.d.slice(0, 7), key: id, v: null })));
export function moveEntry(id, from, to) {
  const ops = [{ k: 'entries', ym: to.d.slice(0, 7), key: id, v: to }];
  if (from.d.slice(0, 7) !== to.d.slice(0, 7)) ops.unshift({ k: 'entries', ym: from.d.slice(0, 7), key: id, v: null });
  commit(ops);
}
export const setReceived = (ym, centre, v) => commit([{ k: 'received', ym, key: centre, v }]);

export const entriesOf = ym => Object.entries(store.months[ym]?.entries || {});
export const allEntries = () => Object.values(store.months).flatMap(m => Object.values(m.entries || {}));
