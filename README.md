# Scanbook

A phone-first log for radiologists. Tap the USG, CT and MRI scans you did, see your share after TDS, and check it against what each centre paid.

Plain HTML, CSS and JavaScript on GitHub Pages. Logins and data are in Firebase (free plan, no card). There is no build step.

Live: https://sandkc1996-dotcom.github.io/scanbook/

## Setup (already done for this repository; repeat only for a copy)

**1. GitHub**

1. Create a repository called `scanbook`. On GitHub's free plan it must be public for Pages.
2. Upload everything in this folder, including `.nojekyll`.
3. Settings > Pages > Deploy from a branch > `main`, `/ (root)`. The app appears at `https://<your-name>.github.io/scanbook/`.

It already works at this point, storing records on that phone only. Those trial records do not move into an account later, so connect the database before logging real work.

**2. Firebase accounts**

1. Go to https://console.firebase.google.com and create a project.
2. Authentication > Get started > Email/Password > Enable. This also sends the password reset emails.

**3. Firebase database**

1. Firestore Database > Create database > Standard edition, location `asia-south1` (Mumbai), **production mode**. The location cannot be changed later.
2. Open the Rules tab, replace everything with the contents of `firestore.rules`, and publish. **Do not skip this. These rules are what stops one doctor reading another's records.**

**4. Connect the two**

1. Project settings > Your apps > Web app. Copy the values into `config.js` and commit. They are public identifiers, not passwords.
2. Reload the app. The sign-in screen replaces "Start on this phone".

Then open it on the phone and choose Add to Home Screen.

## Check before inviting others

- Sign up, log a scan, sign in on a second device, and see the same scan.
- Use Forgot password. The email comes from `noreply@<project>.firebaseapp.com` and may land in spam.

## Changing things

- Scan names: `js/scans.js`. Colours: top of `app.css`. Money rules: `js/calc.js`, then run `npm test`.
- After changing any file except `config.js`, raise `VERSION` in `sw.js`. Phones keep the old copy otherwise.

## How the money works

- Split and TDS are set per centre, and the split per modality. They are copied onto each entry when saved, so changing a split later does not alter past months. "Also apply to entries already saved" in Edit centre updates the current month.
- Your share = amount collected x your %. TDS is taken on your share. In hand = share - TDS.
- An entry without an amount is flagged and left out of the totals, never counted as zero.
- TDS starts at 10%, the usual rate on professional fees in India. Each centre's rate can be changed.

## Data

- `users/{uid}` profile and centres. `users/{uid}/months/{YYYY-MM}` one document per month. `usernames/{name}` maps a username to an email.
- Signing in with a username needs that lookup to be public: someone who guesses an exact username can find its email. The full list cannot be read.
- The project owner can see every doctor's records in the Firebase console. Tell people that before they join.
- There are no patient fields. Keep patient names out of custom scan names.
- Free plan: 150 reset emails a day. If usage grows, turn on Firebase App Check to block scripted abuse.

Font: Schibsted Grotesk, SIL Open Font License (`fonts/OFL.txt`).
