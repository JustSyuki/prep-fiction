// Config de l'app Web Firebase. Où la trouver :
// console.firebase.google.com > projet > roue ⚙ (Paramètres du projet) > onglet Général >
// descends à « Vos applications » > clique sur l'app Web </> (crée-la si absente, surnom libre) >
// « SDK setup and configuration » > choisis « Config » > copie les 6 valeurs ci-dessous.
// Côté console : Authentication > Sign-in method > Email/Password doit être ACTIVÉ (l'appli n'utilise pas Google).
// Ces valeurs ne sont pas secrètes : la sécurité vient de firestore.rules.
// apiKey vide = MODE LOCAL : tout reste sur l'appareil, pas d'écran de compte. Pratique pour tester un fork.
export default {
  apiKey: 'AIzaSyCGRV7cttuywbs_Pf2qCCxu4xJ9BCgZX90',
  authDomain: 'prep-fiction.firebaseapp.com',
  projectId: 'prep-fiction',
  storageBucket: 'prep-fiction.firebasestorage.app',
  messagingSenderId: '589738986972',
  appId: '1:589738986972:web:3296c2fbc001c8caed9319',
};
