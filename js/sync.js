// Accounts and database. Loaded after the first screen is already visible.
import * as fb from '../vendor/firebase.js';
import { store, open, wipe, hydrate, outbox, ack, setOpHandler, kv } from './store.js';

let auth, db, stops = [], hooks, busy = false;
const userRef = uid => fb.doc(db, 'users', uid);
const monthRef = (uid, ym) => fb.doc(db, 'users', uid, 'months', ym);
const nameRef = n => fb.doc(db, 'usernames', n);

export function start(cfg, h) {
  hooks = h;
  const app = fb.initializeApp(cfg);
  auth = fb.initializeAuth(app, { persistence: [fb.indexedDBLocalPersistence, fb.browserLocalPersistence] });
  db = fb.initializeFirestore(app, { localCache: fb.persistentLocalCache({ tabManager: fb.persistentMultipleTabManager() }) });
  if (cfg.emulator) {
    fb.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    fb.connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }
  setOpHandler(ops => { if (auth.currentUser?.uid === store.uid) ops.forEach(send); });
  fb.onAuthStateChanged(auth, u => {
    if (busy) return;
    if (u) attach(u); else if (store.uid && store.uid !== 'local') { detach(); wipe(); hooks.signedOut(); }
  });
}

function detach() { stops.forEach(f => f()); stops = []; }

function attach(u) {
  detach();
  if (store.uid !== u.uid) open(u.uid);
  outbox().forEach(send); // anything saved before the database was ready goes first
  const fail = e => hooks.error(e);
  stops.push(fb.onSnapshot(userRef(u.uid), s => {
    if (s.exists()) hydrate({ profile: s.data() });
    else if (!s.metadata.fromCache && !store.profile) hydrate({ profile: { username: '', email: u.email, centres: [], custom: {} } });
  }, fail));
  stops.push(fb.onSnapshot(fb.collection(db, 'users', u.uid, 'months'), s => {
    if (s.empty && s.metadata.fromCache) return;
    const months = {};
    s.forEach(d => { months[d.id] = d.data(); });
    hydrate({ months });
  }, fail));
  hooks.signedIn();
}

function send(op) {
  const uid = store.uid;
  const p = op.k === 'profile'
    ? fb.setDoc(userRef(uid), op.v, { mergeFields: Object.keys(op.v) })
    : fb.setDoc(monthRef(uid, op.ym), { [op.k]: { [op.key]: op.v ?? fb.deleteField() } }, { mergeFields: [new fb.FieldPath(op.k, op.key)] });
  hooks.pending();
  p.then(() => { if (store.uid === uid) ack(op.id); }, e => {
    // Refused by the rules: retrying cannot help. Anything else stays queued for the next open.
    if (e.code === 'permission-denied' || e.code === 'invalid-argument') ack(op.id);
    hooks.error(e);
  }).finally(() => hooks.pending());
}

async function emailFor(id) {
  if (id.includes('@')) return id;
  const s = await fb.getDoc(nameRef(id.toLowerCase()));
  return s.exists() ? s.data().email : null;
}

export async function signUp({ username, email, password }) {
  if ((await fb.getDoc(nameRef(username))).exists()) throw { code: 'app/username-taken' };
  busy = true;
  try {
    const { user } = await fb.createUserWithEmailAndPassword(auth, email, password);
    const profile = { username, email: user.email, centres: [], custom: {} };
    try {
      const b = fb.writeBatch(db);
      b.set(nameRef(username), { uid: user.uid, email: user.email });
      b.set(userRef(user.uid), profile);
      await b.commit();
    } catch (e) { // someone took the name in between: undo so the email can be used again
      await fb.deleteUser(user).catch(() => {});
      throw e.code === 'permission-denied' ? { code: 'app/username-taken' } : e;
    }
    open(user.uid);
    hydrate({ profile });
    attach(user);
  } finally { busy = false; }
}

export async function signIn(id, password) {
  const email = await emailFor(id);
  if (!email) throw { code: 'auth/invalid-credential' };
  await fb.signInWithEmailAndPassword(auth, email, password);
}

// Says nothing about whether the account exists.
export async function resetPassword(id) {
  const email = await emailFor(id);
  if (email) await fb.sendPasswordResetEmail(auth, email).catch(e => { if (e.code !== 'auth/user-not-found') throw e; });
}

async function forget() {
  detach(); wipe();
  await fb.terminate(db).catch(() => {});
  await fb.clearIndexedDbPersistence(db).catch(() => {}); // leaves nothing behind on a shared computer
}
export async function logOut() { busy = true; await fb.signOut(auth); await forget(); }

export async function deleteAccount(password) {
  const u = auth.currentUser;
  await fb.reauthenticateWithCredential(u, fb.EmailAuthProvider.credential(u.email, password));
  const months = await fb.getDocs(fb.collection(db, 'users', u.uid, 'months'));
  const b = fb.writeBatch(db);
  months.forEach(d => b.delete(d.ref));
  if (store.profile?.username) b.delete(nameRef(store.profile.username));
  b.delete(userRef(u.uid));
  detach();
  await b.commit();
  busy = true;
  await fb.deleteUser(u);
  await forget();
}
