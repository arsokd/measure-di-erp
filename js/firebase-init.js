// js/firebase-init.js - Firebase Initialization & Configuration
//
// DEMO BRANCH - this file is deliberately different from main's. It points
// at the separate measure-di-erp-demo Firebase project, not production, so
// FY2025-26 demo data can live here with zero risk to the real app's data
// or dashboards. Never merge this file's changes back into main.

var firebaseConfig = {
  apiKey: "AIzaSyCYOBSLciuOQ1AmJNGTFZF2V_6yeUxiqyU",
  authDomain: "measure-di-erp-demo.firebaseapp.com",
  projectId: "measure-di-erp-demo",
  storageBucket: "measure-di-erp-demo.firebasestorage.app",
  messagingSenderId: "723972180414",
  appId: "1:723972180414:web:65774489410a51a55991ef"
};

var mainApp = null;
if (typeof firebase !== 'undefined') {
  if (firebase.apps && !firebase.apps.length) {
    try {
      mainApp = firebase.initializeApp(firebaseConfig);
    } catch (e) {
      console.warn("Firebase initializeApp caught error:", e);
    }
  } else if (firebase.apps && firebase.apps.length) {
    mainApp = firebase.app();
  }
}

var db = null;
var auth = null;
var storage = null;
if (typeof firebase !== 'undefined') {
  try {
    if (mainApp && typeof mainApp.firestore === 'function') {
      db = mainApp.firestore();
    } else if (typeof firebase.firestore === 'function') {
      db = firebase.firestore();
    }
    if (mainApp && typeof mainApp.auth === 'function') {
      auth = mainApp.auth();
    } else if (typeof firebase.auth === 'function') {
      auth = firebase.auth();
    }
    // Real file storage for attachments (Leads/Quotations/Orders/Invoices) -
    // a Firestore document hard-caps at 1 MiB, which an embedded base64
    // attachment blows past almost immediately, so attachments live here
    // instead and the record just keeps a download URL. Only available on
    // pages that load the firebase-storage-compat.js script tag.
    if (mainApp && typeof mainApp.storage === 'function') {
      storage = mainApp.storage();
    } else if (typeof firebase.storage === 'function') {
      storage = firebase.storage();
    }
  } catch (e) {
    console.warn("Firebase firestore/auth/storage init fallback:", e);
  }
}

window.db = db;
window.auth = auth;
window.storage = storage;
window.firebaseConfig = firebaseConfig;
