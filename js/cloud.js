// Synchro Firebase (optionnelle). Sans apiKey dans firebase-config.js, l'appli reste en mode local.
// Toutes les données d'un compte tiennent dans un seul document : users/{uid}.
import CONFIG from './firebase-config.js';

const V = '12.6.0';
export const enabled = !!CONFIG.apiKey && !/[?&]local\b/.test(location.search);

let F, auth, db, unsub = null, timer = null, lastSent = '';

export async function init({ user, data, empty }) {
  if (!enabled) return;
  const base = `https://www.gstatic.com/firebasejs/${V}/`;
  const mods = await Promise.all(['app', 'auth', 'firestore'].map(m => import(`${base}firebase-${m}.js`)));
  F = Object.assign({}, ...mods);
  const app = F.initializeApp(CONFIG);
  auth = F.getAuth(app);
  try {
    db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) });
  } catch {
    db = F.getFirestore(app);
  }
  F.onAuthStateChanged(auth, u => {
    if (unsub) unsub();
    unsub = null;
    user(u);
    if (!u) return;
    unsub = F.onSnapshot(F.doc(db, 'users', u.uid), { includeMetadataChanges: true }, s => {
      if (s.metadata.hasPendingWrites || timer) return; // nos propres écritures
      if (!s.exists()) { if (!s.metadata.fromCache) empty(); return; } // compte neuf : on envoie ce qu'il y a sur l'appareil
      const state = s.data().state;
      if (state !== lastSent) { lastSent = state; data(JSON.parse(state)); }
    }, e => console.error(e));
  });
}

// Envoi groupé : une écriture max toutes les 600 ms.
export function push(S) {
  if (!auth?.currentUser) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    const state = JSON.stringify({ ...S, guest: false });
    if (state === lastSent) return;
    lastSent = state;
    F.setDoc(F.doc(db, 'users', auth.currentUser.uid), { state, updatedAt: Date.now() }).catch(e => console.error(e));
  }, 600);
}

export const signIn = (email, pw) => F.signInWithEmailAndPassword(auth, email.trim(), pw);
export const signUp = (email, pw) => F.createUserWithEmailAndPassword(auth, email.trim(), pw);
export const resetPw = email => F.sendPasswordResetEmail(auth, email.trim());
export const signOut = () => { lastSent = ''; return F.signOut(auth); };
