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

window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyAFdXOEYmHRG2LJGeMBWw6dMFCNV_5WAw8",
  authDomain: "marvel-44382.firebaseapp.com",
  databaseURL: "https://marvel-44382-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "marvel-44382",
  storageBucket: "marvel-44382.firebasestorage.app",
  messagingSenderId: "441612199139",
  appId: "1:441612199139:web:30650bfdefa6f2e5c311d6",
  measurementId: "G-VJM9T4CWTN"
};

*/

/* Firebase JavaScript SDK version loaded from Google's CDN.
   Only change this if Firebase tells you to. */
window.FIREBASE_SDK_VERSION = "13.1.0";
