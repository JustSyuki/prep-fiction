// Config de l'app Web Firebase. Où la trouver :
// console.firebase.google.com > projet > roue ⚙ (Paramètres du projet) > onglet Général >
// descends à « Vos applications » > clique sur l'app Web </> (crée-la si absente, surnom libre) >
// « SDK setup and configuration » > choisis « Config » > copie les 6 valeurs ci-dessous.
// Côté console : Authentication > Sign-in method > Email/Password doit être ACTIVÉ (l'appli n'utilise pas Google).
// Ces valeurs ne sont pas secrètes : la sécurité vient de firestore.rules.
// apiKey vide = MODE LOCAL : tout reste sur l'appareil, pas d'écran de compte. Pratique pour tester un fork.
export default {
  apiKey: '',
  authDomain: '',
  projectId: '',
  storageBucket: '',
  messagingSenderId: '',
  appId: '',
};
