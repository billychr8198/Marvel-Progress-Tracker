# Turning on accounts (Firebase setup)

About 15 minutes, no credit card. When you're done, people can create an
account (email + password, or Google) and their progress follows them across
devices.

Until you finish step 6, the site keeps working exactly as before — saving in
the browser only, with no sign-in screen.

---

## 1. Create the Firebase project

1. Go to **https://console.firebase.google.com** and sign in with your Google account.
2. **Create a project.** Name it something like `focus-initiative`.
3. When it asks about Google Analytics, you can switch it **off** — the site doesn't use it.
4. Wait for it to finish, then **Continue**.

You're on the free **Spark** plan by default. That covers everything here.

## 2. Switch on sign-in methods

1. Left sidebar: **Build → Authentication → Get started**.
2. **Sign-in method** tab:
   - **Email/Password** → Enable → Save. (Leave "Email link" off.)
   - **Google** → Enable → pick your email as the *Project support email* → Save.
3. While you're in the Google provider, set **Public-facing name** to
   `The Focus Initiative`. That's the name your friends see on Google's
   "Choose an account" screen, instead of the raw project ID.

## 3. Allow your website's address

Firebase only lets sign-in happen from addresses you approve.

1. **Authentication → Settings → Authorized domains → Add domain**.
2. Add each address your site lives at — **domain only, no `https://` and no path**:
   - `billy819.github.io`
   - your Cloudflare address, e.g. `focus-initiative.pages.dev` (if you use it)
   - any custom domain you add later

`localhost` is already on the list, for testing on your own computer.

## 4. Create the database

1. Left sidebar: **Build → Firestore Database → Create database**.
2. If asked for an edition, choose **Standard**. (The free quotas apply to Standard.)
3. **Location:** pick one close to you and your friends — `asia-southeast2 (Jakarta)`
   is the closest to Indonesia. **This cannot be changed later.**
4. Start in **production mode**. That locks everything; the next step opens
   exactly what's needed.

## 5. Publish the security rules

1. **Firestore Database → Rules** tab.
2. Delete what's there and paste in the full contents of `firestore.rules`
   from this project.
3. **Publish**.

These rules are what keep each person's data private. Everyone can only read
and write their own document.

## 6. Connect the website to Firebase

1. Click the **gear icon → Project settings**.
2. Scroll to **Your apps** → click the **`</>`** (Web) icon.
3. Nickname: `focus-initiative-web`. **Don't** tick Firebase Hosting. → **Register app**.
4. Firebase shows a block like this:

   ```js
   const firebaseConfig = {
     apiKey: "AIzaSy...",
     authDomain: "focus-initiative-xxxxx.firebaseapp.com",
     projectId: "focus-initiative-xxxxx",
     storageBucket: "focus-initiative-xxxxx.firebasestorage.app",
     messagingSenderId: "123456789012",
     appId: "1:123456789012:web:abc123"
   };
   ```

5. Open **`js/firebase-config.js`** and replace

   ```js
   window.FIREBASE_CONFIG = null;
   ```

   with

   ```js
   window.FIREBASE_CONFIG = {
     apiKey: "AIzaSy...",
     authDomain: "focus-initiative-xxxxx.firebaseapp.com",
     projectId: "focus-initiative-xxxxx",
     storageBucket: "focus-initiative-xxxxx.firebasestorage.app",
     messagingSenderId: "123456789012",
     appId: "1:123456789012:web:abc123"
   };
   ```

   (Only the values change — keep `window.FIREBASE_CONFIG =` at the start.)

6. Commit and push. GitHub Pages and Cloudflare both redeploy on their own.

**Is it OK that these keys are in a public repo?** Yes. Firebase web config
values are identifiers, not passwords — every Firebase website sends them to
the browser anyway. What protects the data is the security rules from step 5.

## 7. Try it

1. Open your site and hard-refresh once (**Ctrl+Shift+R**, or **Cmd+Shift+R** on Mac).
2. The sign-in screen appears. **Create account.**
3. If this browser already had logged days, you'll see a message that they've
   been saved to your account.
4. Open the site on your phone, **sign in with the same account** — your
   calendar, heroes and numbers are all there.
5. Log something on the phone. Within a second or two the laptop shows it too.

In Firebase you can watch it happen: **Firestore Database → Data → users**
shows one document per account.

---

## How syncing works

- Each browser keeps a working copy, so logging is instant and works offline.
  Changes go up to the cloud automatically about a second after you make them.
- Every device listens for changes, so updates appear live without reloading.
- If two devices change **different** days, both changes are kept.
  If they change the **same** day, the most recent change wins.
- A deleted day stays deleted everywhere — an old device coming back online
  can't bring it back.
- Signing out removes the progress from that device. It's safe in the account
  and comes back the moment you sign in again.

The header chip shows what's happening: **Synced**, **Saving…**,
**Offline · saved here**, or **Sync problem** (tap it for details).

## What the free plan covers

Free (Spark) limits at the time of writing: Authentication for 50,000 monthly
active users, and Firestore with 1 GiB stored, 50,000 reads and 20,000 writes
per day. Each saved change is one write, and a full 183-day run is roughly
100 KB per person. For you and a group of friends that's nowhere near any limit.

## A note on privacy

As the owner of the Firebase project, you can open the Firestore console and
see every account's data — hours, subjects, projects and notes. That's normal
for any app, but worth telling your friends before they sign up.

---

## Troubleshooting

| What you see | Fix |
|---|---|
| *This site's address isn't on the Firebase allow-list yet* | Add the domain in step 3. Domain only — no `https://`, no `/Marvel-Work-Progress-Tracker`. |
| *That sign-in method hasn't been switched on* | Enable Email/Password or Google in step 2. |
| *The cloud refused access* | The rules from step 5 weren't published, or were pasted incompletely. |
| *Your browser blocked the Google pop-up* | Allow pop-ups for the site, or use email and password. |
| No sign-in screen at all | `js/firebase-config.js` still says `null`, or the browser has the old file cached — hard-refresh. |
| *Couldn't reach the sync service* | A network or content blocker is stopping `gstatic.com` or `googleapis.com`. Progress still saves locally. |
| Password reset email never arrives | It comes from `noreply@<your-project>.firebaseapp.com` — check spam. |
| Header chip stuck on *Saving…* | You're offline. It catches up automatically when you reconnect. |
