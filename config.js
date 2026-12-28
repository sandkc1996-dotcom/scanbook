// Paste the values from Firebase > Project settings > Your apps > Web app.
// These values are public identifiers, not secrets. firestore.rules is what protects the data.
// While apiKey is empty the app runs in "this phone only" mode with no accounts.
export default {
  apiKey: "",
  authDomain: "",
  projectId: "",
  appId: ""
};
