/* ============================================================
   FIREBASE CONFIG — the only file you need to edit to turn on
   accounts and cross-device sync.

   1. Create a Firebase project and register a Web app
      (full walkthrough in FIREBASE-SETUP.md).
   2. Firebase shows you a `firebaseConfig` object. Paste its values
      below, replacing `null`.
   3. Commit and push. Done.

   Leave it as `null` and the site still works exactly as before —
   progress is saved in the browser only, with no sign-in screen.

   Is it safe to put these keys in a public repo? Yes. Firebase web
   config values are identifiers, not secrets — every Firebase site
   ships them to the browser. What protects your data is the
   Firestore security rules (see firestore.rules).
   ============================================================ */

window.FIREBASE_CONFIG = null;

/* Example of what it looks like once filled in:

window.FIREBASE_CONFIG = {
  apiKey:            "AIzaSy...",
  authDomain:        "focus-initiative-xxxxx.firebaseapp.com",
  projectId:         "focus-initiative-xxxxx",
  storageBucket:     "focus-initiative-xxxxx.firebasestorage.app",
  messagingSenderId: "123456789012",
  appId:             "1:123456789012:web:abc123def456"
};

*/

/* Firebase JavaScript SDK version loaded from Google's CDN.
   Only change this if Firebase tells you to. */
window.FIREBASE_SDK_VERSION = "13.1.0";
