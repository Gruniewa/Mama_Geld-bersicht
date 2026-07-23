// Firebase-Konfiguration für "mamaihrescheine"
const firebaseConfig = {
  apiKey: "AIzaSyCyaMfBTEAPjThjsgs2b6LdiBXG0hfxehE",
  authDomain: "mamaihrescheine.firebaseapp.com",
  databaseURL: "https://mamaihrescheine-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "mamaihrescheine",
  storageBucket: "mamaihrescheine.firebasestorage.app",
  messagingSenderId: "783811319715",
  appId: "1:783811319715:web:d5da6041a2af119c1bac16"
};

firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();
const auth = firebase.auth();
// Hinweis: Firebase Storage wird bewusst NICHT genutzt — Bilder werden
// verkleinert und als Base64-Text direkt im Firestore-Dokument gespeichert.
// Das spart die Storage-Einrichtung und war die wahrscheinlichste Ursache
// für frühere Verbindungsfehler.
