/* ==========================================================================
   KONFIGURATION — hier oben einfach direkt anpassen
   ========================================================================== */

// Trag hier direkt deinen Groq API-Key ein, wenn du ihn nicht jedes Mal
// in den Einstellungen eingeben willst (z.B. wenn nur du selbst die App nutzt).
// Leer lassen ("") = App fragt/nutzt den Key aus den Einstellungen (localStorage).
const GROQ_API_KEY = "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";

// Groq-Modelle: Groq ändert sein Modell-Lineup regelmäßig. Falls ein Modell
// nicht mehr funktioniert ("model_decommissioned"), hier einfach den
// Modellnamen austauschen (siehe https://console.groq.com/docs/models).
const GROQ_VISION_MODEL = "meta-llama/llama-4-scout-17b-16e-instruct";
const GROQ_VISION_MODEL_FALLBACK = "qwen/qwen3.6-27b";
const GROQ_CHAT_MODEL = "openai/gpt-oss-120b";

const DEFAULT_PASSWORD = "MAMA75";

// Feste Kategorie-IDs (10 Stück). Diese IDs ändern sich NIE — nur die
// zugehörigen Anzeigenamen können in den Einstellungen umbenannt werden.
// Dadurch bleiben alte Artikel immer in "ihrer" Kategorie, auch nach Umbenennung.
const DEFAULT_CATEGORY_NAMES = {
  cat1: "Lebensmittel",
  cat2: "Getränke",
  cat3: "Drogerie & Kosmetik",
  cat4: "Haushalt & Reinigung",
  cat5: "Kleidung & Schuhe",
  cat6: "Gesundheit & Apotheke",
  cat7: "Elektronik & Technik",
  cat8: "Freizeit & Hobby",
  cat9: "Restaurant & Café",
  cat10: "Sonstiges"
};
const CATEGORY_IDS = Object.keys(DEFAULT_CATEGORY_NAMES);
let categoryNames = { ...DEFAULT_CATEGORY_NAMES }; // wird beim Start aus Firestore geladen

/* ==========================================================================
   HILFSFUNKTIONEN
   ========================================================================== */

async function sha256(text) {
  const enc = new TextEncoder().encode(text);
  const buf = await crypto.subtle.digest("SHA-256", enc);
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
}

function formatEuro(n) {
  return (Number(n) || 0).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
}

function formatDate(d) {
  return d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function getGroqKey() {
  return GROQ_API_KEY || localStorage.getItem("groqApiKey") || "";
}

function getCatName(id) {
  return categoryNames[id] || id;
}

function getCatIdByName(name) {
  const found = Object.entries(categoryNames).find(([id, n]) => n.trim().toLowerCase() === String(name).trim().toLowerCase());
  return found ? found[0] : "cat10";
}

function $(sel) { return document.querySelector(sel); }
function $all(sel) { return Array.from(document.querySelectorAll(sel)); }

/* ==========================================================================
   BILD-KOMPRIMIERUNG (Base64 hin und zurück)
   ========================================================================== */

// Verkleinert ein Bild auf max. 1000px Kantenlänge und komprimiert es als JPEG,
// damit es klein genug ist, um direkt (verschlüsselt über die Verbindung, als
// Base64-Text) in einem Firestore-Dokument gespeichert zu werden.
function compressImageToBase64(file, maxDim = 1000, quality = 0.7) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const reader = new FileReader();
    reader.onload = () => { img.src = reader.result; };
    reader.onerror = reject;
    img.onload = () => {
      let { width, height } = img;
      if (width > height && width > maxDim) { height = Math.round(height * (maxDim / width)); width = maxDim; }
      else if (height > maxDim) { width = Math.round(width * (maxDim / height)); height = maxDim; }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d").drawImage(img, 0, 0, width, height);
      const dataUrl = canvas.toDataURL("image/jpeg", quality);
      resolve({ base64: dataUrl.split(",")[1], mime: "image/jpeg", previewDataUrl: dataUrl });
    };
    img.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// Wandelt gespeicherte Base64-Daten wieder in ein anzeigbares Bild zurück.
function base64ToDataUrl(base64, mime) {
  return `data:${mime || "image/jpeg"};base64,${base64}`;
}

/* ==========================================================================
   AUTH / LOGIN (eigenes Passwort-System, kein Firebase-Auth-Login)
   ========================================================================== */

const AUTH_DOC = () => db.collection("meta").doc("auth");
const CATEGORY_DOC = () => db.collection("meta").doc("categories");

async function getAuthDoc() {
  const snap = await AUTH_DOC().get();
  if (!snap.exists) return null;
  return snap.data();
}

async function ensureAnonAuth() {
  if (auth.currentUser) return;
  try {
    await auth.signInAnonymously();
  } catch (e) {
    // Falls anonyme Anmeldung nicht aktiviert ist (z.B. Firestore läuft im
    // Test-Modus ohnehin offen) blockieren wir die App nicht deswegen.
    console.warn("Anonyme Firebase-Anmeldung nicht möglich, fahre ohne fort:", e.message);
  }
}

async function loadCategoryNames() {
  try {
    const snap = await CATEGORY_DOC().get();
    if (snap.exists) {
      categoryNames = { ...DEFAULT_CATEGORY_NAMES, ...snap.data() };
    } else {
      categoryNames = { ...DEFAULT_CATEGORY_NAMES };
      await CATEGORY_DOC().set(categoryNames);
    }
  } catch (e) {
    console.warn("Kategorienamen konnten nicht geladen werden, nutze Standardwerte:", e);
    categoryNames = { ...DEFAULT_CATEGORY_NAMES };
  }
}

$("#loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const pass = $("#passwordInput").value;
  const errEl = $("#loginError");
  errEl.classList.add("hidden");
  try {
    await ensureAnonAuth();
    let authData = await getAuthDoc();

    if (!authData) {
      // Erstes Mal überhaupt: Standardpasswort prüfen
      if (pass === DEFAULT_PASSWORD) {
        sessionStorage.setItem("loggedIn", "1");
        showScreen("forceChangeScreen");
        return;
      } else {
        errEl.textContent = "Falsches Passwort.";
        errEl.classList.remove("hidden");
        return;
      }
    }

    const hash = await sha256(pass);
    if (hash === authData.passwordHash) {
      sessionStorage.setItem("loggedIn", "1");
      if (authData.mustChangePassword) {
        showScreen("forceChangeScreen");
      } else {
        enterApp();
      }
    } else {
      errEl.textContent = "Falsches Passwort.";
      errEl.classList.remove("hidden");
    }
  } catch (err) {
    console.error(err);
    errEl.textContent = "Verbindungsfehler: " + err.message;
    errEl.classList.remove("hidden");
  }
});

$("#forceChangeForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const p1 = $("#newPass1").value;
  const p2 = $("#newPass2").value;
  const errEl = $("#changeError");
  errEl.classList.add("hidden");
  if (p1 !== p2) {
    errEl.textContent = "Passwörter stimmen nicht überein.";
    errEl.classList.remove("hidden");
    return;
  }
  if (p1.length < 4) {
    errEl.textContent = "Mindestens 4 Zeichen.";
    errEl.classList.remove("hidden");
    return;
  }
  try {
    const hash = await sha256(p1);
    await AUTH_DOC().set({ passwordHash: hash, mustChangePassword: false });
    enterApp();
  } catch (err) {
    console.error(err);
    errEl.textContent = "Konnte Passwort nicht speichern: " + err.message;
    errEl.classList.remove("hidden");
  }
});

// Passwort zurücksetzen (Einstellungen) — setzt auf MAMA75 zurück und meldet ab
$("#resetPassBtn").addEventListener("click", async () => {
  if (!confirm("Passwort wirklich auf MAMA75 zurücksetzen? Du wirst danach abgemeldet.")) return;
  const msg = $("#resetPassMsg");
  msg.classList.remove("hidden");
  try {
    const hash = await sha256(DEFAULT_PASSWORD);
    await AUTH_DOC().set({ passwordHash: hash, mustChangePassword: true });
    msg.textContent = "Zurückgesetzt. Du wirst abgemeldet…";
    msg.style.color = "var(--green)";
    setTimeout(() => {
      sessionStorage.removeItem("loggedIn");
      showScreen("loginScreen");
      $("#passwordInput").value = "";
    }, 900);
  } catch (err) {
    console.error(err);
    msg.textContent = "Fehler beim Zurücksetzen: " + err.message;
    msg.style.color = "var(--red)";
  }
});

$("#logoutBtn").addEventListener("click", () => {
  sessionStorage.removeItem("loggedIn");
  showScreen("loginScreen");
  $("#passwordInput").value = "";
});

function showScreen(id) {
  $all(".screen").forEach(s => s.classList.add("hidden"));
  $("#app").classList.add("hidden");
  $(`#${id}`).classList.remove("hidden");
}

async function enterApp() {
  $all(".screen").forEach(s => s.classList.add("hidden"));
  $("#app").classList.remove("hidden");
  await loadCategoryNames();
  loadGroqKeyIntoSettings();
  renderCategoryRenameInputs();
  refreshAllData();
}

/* ==========================================================================
   SIDEBAR / NAVIGATION
   ========================================================================== */

const TAB_TITLES = {
  start: "Startseite",
  neu: "Neuer Eintrag",
  verwalten: "Verwalten",
  chat: "KI-Chat",
  diagramme: "Diagramme",
  einstellungen: "Einstellungen"
};

function switchTab(tab) {
  $all(".nav-item[data-tab]").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
  $all(".tab-panel").forEach(p => p.classList.remove("active"));
  $(`#tab-${tab}`).classList.add("active");
  $("#topbarTitle").textContent = TAB_TITLES[tab];
  closeMobileSidebar();
  if (tab === "diagramme") renderAllCharts();
  if (tab === "verwalten") renderManageList();
}

$all(".nav-item[data-tab]").forEach(btn => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});
$("#quickAddBtn").addEventListener("click", () => switchTab("neu"));

$("#sidebarToggle").addEventListener("click", () => {
  $("#sidebar").classList.toggle("collapsed");
});
$("#mobileMenuBtn").addEventListener("click", () => {
  $("#sidebar").classList.add("mobile-open");
  $("#sidebarOverlay").classList.remove("hidden");
});
$("#sidebarOverlay").addEventListener("click", closeMobileSidebar);
function closeMobileSidebar() {
  $("#sidebar").classList.remove("mobile-open");
  $("#sidebarOverlay").classList.add("hidden");
}

/* ==========================================================================
   KATEGORIEN UMBENENNEN (Einstellungen)
   ========================================================================== */

function renderCategoryRenameInputs() {
  const el = $("#categoryRenameList");
  el.innerHTML = "";
  CATEGORY_IDS.forEach((id, idx) => {
    const row = document.createElement("div");
    row.className = "category-rename-row";
    row.innerHTML = `
      <span class="cat-index">${idx + 1}.</span>
      <input type="text" class="cat-rename-input" data-catid="${id}" value="${escapeHtml(categoryNames[id])}">
    `;
    el.appendChild(row);
  });
}

$("#saveCategoryNamesBtn").addEventListener("click", async () => {
  const msg = $("#categoryNamesMsg");
  msg.classList.remove("hidden");
  const updated = {};
  $all(".cat-rename-input").forEach(inp => {
    const val = inp.value.trim();
    updated[inp.dataset.catid] = val || DEFAULT_CATEGORY_NAMES[inp.dataset.catid];
  });
  try {
    await CATEGORY_DOC().set(updated);
    categoryNames = updated;
    msg.textContent = "Kategorienamen gespeichert ✓";
    msg.style.color = "var(--green)";
    renderHome();
  } catch (err) {
    console.error(err);
    msg.textContent = "Fehler beim Speichern: " + err.message;
    msg.style.color = "var(--red)";
  }
});

function loadGroqKeyIntoSettings() {
  $("#groqKeyInput").value = localStorage.getItem("groqApiKey") || "";
  if (GROQ_API_KEY) {
    $("#groqKeyInput").placeholder = "Key ist bereits fest in app.js eingetragen";
  }
}
$("#saveGroqKeyBtn").addEventListener("click", () => {
  const val = $("#groqKeyInput").value.trim();
  localStorage.setItem("groqApiKey", val);
  const msg = $("#groqKeyMsg");
  msg.textContent = "Gespeichert ✓";
  msg.style.color = "var(--green)";
  msg.classList.remove("hidden");
});

/* ==========================================================================
   NEUER EINTRAG: Foto -> Groq Vision -> Review -> Speichern
   (oder direkt manuell ohne Foto)
   ========================================================================== */

let currentImageBase64 = null; // komprimiertes Base64 (ohne data:-Prefix)
let currentImageMime = null;

$("#chooseFileBtn").addEventListener("click", () => $("#receiptFileInput").click());
$("#uploadArea").addEventListener("click", (e) => {
  if (e.target.id === "uploadArea" || e.target.classList.contains("upload-prompt")) {
    $("#receiptFileInput").click();
  }
});

$("#receiptFileInput").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  $("#analyzeStatus").classList.remove("hidden");
  $("#analyzeStatus").textContent = "Bild wird komprimiert…";
  try {
    const { base64, mime, previewDataUrl } = await compressImageToBase64(file);
    currentImageBase64 = base64;
    currentImageMime = mime;
    $("#receiptPreview").src = previewDataUrl;
    $("#receiptPreview").classList.remove("hidden");
    $("#uploadPrompt").classList.add("hidden");
    $("#analyzeBtn").classList.remove("hidden");
    $("#analyzeStatus").classList.add("hidden");
  } catch (err) {
    console.error(err);
    $("#analyzeStatus").textContent = "Fehler beim Verarbeiten des Bildes.";
  }
});

function buildAnalyzePrompt() {
  const catList = CATEGORY_IDS.map(id => categoryNames[id]);
  return `Du bekommst das Foto eines Einkaufsbelegs (Kassenzettel, Rechnung o.ä.). Analysiere ihn sorgfältig und liste JEDE einzelne Ware einzeln auf.
Antworte AUSSCHLIESSLICH mit einem validen JSON-Array, ohne Markdown-Codeblock, ohne Erklärtext, ohne Präfix. Format pro Eintrag:
{"name": "Warenname", "category": "eine der folgenden Kategorien", "price": Zahl_als_float}

Erlaubte Kategorien (wähle exakt eine passende pro Artikel, exakt so geschrieben):
${catList.map(c => `- ${c}`).join("\n")}

Regeln:
- Preise als Dezimalzahl mit Punkt, z.B. 2.49 (keine Währungssymbole, kein Komma).
- Wenn ein Preis auf dem Beleg nicht eindeutig lesbar ist, schätze ihn möglichst genau.
- Rabatte/Pfand als eigene Zeile mit passender Kategorie ("${categoryNames.cat10}") falls nicht zuordenbar.
- WICHTIG für gültiges JSON: JEDER Wert (auch Artikelnummern, Codes oder Kürzel) muss in doppelten Anführungszeichen stehen, außer der Preis. Keine Kommentare, keine trailing commas, keine einfachen Anführungszeichen.
- Gib NUR das reine JSON-Array zurück, sonst nichts — keine Erklärung davor oder danach.`;
}

async function callGroqVision(base64Image, mime, model) {
  const key = getGroqKey();
  if (!key) throw new Error("NO_KEY");
  const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${key}`
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: buildAnalyzePrompt() },
            { type: "image_url", image_url: { url: `data:${mime};base64,${base64Image}` } }
          ]
        }
      ],
      temperature: 0.1,
      max_tokens: 2000
    })
  });
  if (!resp.ok) {
    const errBody = await resp.text();
    throw new Error(`GROQ_HTTP_${resp.status}: ${errBody}`);
  }
  const data = await resp.json();
  return data.choices[0].message.content;
}

function extractJsonArray(text) {
  let cleaned = text.trim().replace(/^```(json)?/i, "").replace(/```$/, "").trim();
  const start = cleaned.indexOf("[");
  const end = cleaned.lastIndexOf("]");
  if (start === -1 || end === -1) throw new Error("Kein JSON-Array in der KI-Antwort gefunden. Rohantwort: " + text.slice(0, 300));
  let jsonStr = cleaned.slice(start, end + 1);

  // Versuch 1: direkt parsen
  try {
    return JSON.parse(jsonStr);
  } catch (e1) {
    console.warn("Direktes JSON-Parsen fehlgeschlagen, versuche Reparatur…", e1.message);
  }

  // Versuch 2: typische Fehler reparieren (trailing commas, smarte Anführungszeichen,
  // unquotierte Werte wie Artikelcodes, Kommentare)
  try {
    let repaired = jsonStr
      .replace(/[“”]/g, '"')
      .replace(/[‘’]/g, "'")
      .replace(/,\s*([}\]])/g, "$1") // trailing commas
      .replace(/(:\s*)([A-Za-zÄÖÜäöüß][\w.\-/]*)\s*([,}])/g, '$1"$2"$3'); // unquotierte Werte quoten
    return JSON.parse(repaired);
  } catch (e2) {
    console.warn("Reparatur fehlgeschlagen, versuche Einzelobjekt-Extraktion…", e2.message);
  }

  // Versuch 3: einzelne {...}-Objekte per Regex herausziehen und jedes für sich parsen,
  // fehlerhafte einzelne Einträge überspringen statt alles abzubrechen
  const objectMatches = jsonStr.match(/\{[^{}]*\}/g) || [];
  const items = [];
  for (const objStr of objectMatches) {
    try {
      let fixed = objStr
        .replace(/[“”]/g, '"')
        .replace(/,\s*}/g, "}")
        .replace(/(:\s*)([A-Za-zÄÖÜäöüß][\w.\-/]*)\s*([,}])/g, '$1"$2"$3');
      items.push(JSON.parse(fixed));
    } catch (e3) {
      console.warn("Einzelnes Artikel-Objekt konnte nicht gelesen werden, wird übersprungen:", objStr);
    }
  }
  if (items.length > 0) return items;

  throw new Error("Konnte die KI-Antwort nicht als JSON lesen. Rohantwort: " + text.slice(0, 300));
}

$("#analyzeBtn").addEventListener("click", async () => {
  const statusEl = $("#analyzeStatus");
  statusEl.classList.remove("hidden");
  statusEl.textContent = "🧠 Wird analysiert…";
  $("#analyzeBtn").disabled = true;

  if (!getGroqKey()) {
    statusEl.textContent = "Kein Groq API-Key hinterlegt. Bitte oben in app.js oder unter Einstellungen eintragen.";
    $("#analyzeBtn").disabled = false;
    return;
  }

  try {
    let raw;
    try {
      raw = await callGroqVision(currentImageBase64, currentImageMime, GROQ_VISION_MODEL);
    } catch (e) {
      console.warn("Primäres Vision-Modell fehlgeschlagen, versuche Fallback…", e);
      raw = await callGroqVision(currentImageBase64, currentImageMime, GROQ_VISION_MODEL_FALLBACK);
    }
    const items = extractJsonArray(raw);
    if (!Array.isArray(items) || items.length === 0) throw new Error("Keine Artikel erkannt");
    renderItemsEditor(items.map(it => ({
      name: it.name || "Unbekannt",
      categoryId: getCatIdByName(it.category),
      price: Number(it.price) || 0
    })));
    statusEl.textContent = "✓ Analyse abgeschlossen. Bitte prüfen und speichern.";
  } catch (err) {
    console.error(err);
    const shortMsg = (err.message || String(err)).slice(0, 200);
    statusEl.textContent = "Fehler bei der Analyse: " + shortMsg + " — du kannst die Artikel jetzt manuell eintragen.";
    renderItemsEditor([]);
  } finally {
    $("#analyzeBtn").disabled = false;
  }
});

// Manuell ohne Foto eintragen
$("#manualAddBtn").addEventListener("click", () => {
  renderItemsEditor([{ name: "", categoryId: "cat1", price: 0 }]);
  $("#reviewCard").scrollIntoView({ behavior: "smooth", block: "start" });
});

function renderItemsEditor(items) {
  $("#reviewCard").classList.remove("hidden");
  const editor = $("#itemsEditor");
  editor.innerHTML = "";
  items.forEach(item => addItemRow(item));
  updateReviewTotal();
}

function addItemRow(item = { name: "", categoryId: "cat1", price: 0 }) {
  const row = document.createElement("div");
  row.className = "item-row";
  row.innerHTML = `
    <input type="text" class="item-name-input" value="${escapeHtml(item.name)}" placeholder="Bezeichnung / Grund">
    <select class="item-category-select">
      ${CATEGORY_IDS.map(id => `<option value="${id}" ${id === item.categoryId ? "selected" : ""}>${escapeHtml(categoryNames[id])}</option>`).join("")}
    </select>
    <input type="number" step="0.01" class="item-price-input" value="${item.price.toFixed(2)}">
    <button type="button" class="item-remove" title="Entfernen">✕</button>
  `;
  row.querySelector(".item-remove").addEventListener("click", () => {
    row.remove();
    updateReviewTotal();
  });
  row.querySelector(".item-price-input").addEventListener("input", updateReviewTotal);
  $("#itemsEditor").appendChild(row);
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

$("#addItemRowBtn").addEventListener("click", () => {
  $("#reviewCard").classList.remove("hidden");
  addItemRow();
});

function updateReviewTotal() {
  let total = 0;
  $all(".item-row").forEach(row => {
    total += parseFloat(row.querySelector(".item-price-input").value) || 0;
  });
  $("#reviewTotal").textContent = formatEuro(total);
}

$("#saveReceiptBtn").addEventListener("click", async () => {
  const rows = $all(".item-row");
  if (rows.length === 0) {
    alert("Keine Artikel zum Speichern vorhanden.");
    return;
  }
  const items = rows.map(row => ({
    name: row.querySelector(".item-name-input").value.trim() || "Unbekannt",
    categoryId: row.querySelector(".item-category-select").value,
    price: parseFloat(row.querySelector(".item-price-input").value) || 0
  }));
  const total = items.reduce((s, i) => s + i.price, 0);

  $("#saveReceiptBtn").disabled = true;
  $("#saveReceiptBtn").textContent = "Speichert…";

  try {
    await ensureAnonAuth();
    const docData = {
      items,
      total,
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    };
    if (currentImageBase64) {
      docData.imageBase64 = currentImageBase64;
      docData.imageMime = currentImageMime;
    }
    await db.collection("receipts").add(docData);
    resetNeuTab();
    switchTab("start");
    refreshAllData();
  } catch (err) {
    console.error(err);
    alert("Fehler beim Speichern: " + err.message);
  } finally {
    $("#saveReceiptBtn").disabled = false;
    $("#saveReceiptBtn").textContent = "💾 Speichern";
  }
});

function resetNeuTab() {
  currentImageBase64 = null;
  currentImageMime = null;
  $("#receiptFileInput").value = "";
  $("#receiptPreview").classList.add("hidden");
  $("#uploadPrompt").classList.remove("hidden");
  $("#analyzeBtn").classList.add("hidden");
  $("#analyzeStatus").classList.add("hidden");
  $("#reviewCard").classList.add("hidden");
  $("#itemsEditor").innerHTML = "";
}

/* ==========================================================================
   DATEN LADEN / STARTSEITE / DIAGRAMME
   ========================================================================== */

let allReceipts = []; // { id, items:[{name,categoryId,price}], total, createdAt, imageBase64, imageMime }

function normalizeItem(i) {
  // Fallback für evtl. älteres Datenformat (category-Text statt categoryId)
  const categoryId = i.categoryId || (i.category ? getCatIdByName(i.category) : "cat10");
  return { name: i.name || "Unbekannt", categoryId, price: Number(i.price) || 0 };
}

async function fetchAllReceipts() {
  const snap = await db.collection("receipts").orderBy("createdAt", "desc").get();
  allReceipts = snap.docs.map(doc => {
    const d = doc.data();
    return {
      id: doc.id,
      items: (d.items || []).map(normalizeItem),
      total: d.total || 0,
      createdAt: d.createdAt ? d.createdAt.toDate() : new Date(),
      imageBase64: d.imageBase64 || null,
      imageMime: d.imageMime || "image/jpeg"
    };
  });
}

async function refreshAllData() {
  try {
    await ensureAnonAuth();
    await fetchAllReceipts();
    renderHome();
  } catch (err) {
    console.error("Fehler beim Laden der Daten:", err);
  }
}

function renderHome() {
  const now = new Date();
  const monthReceipts = allReceipts.filter(r => r.createdAt.getMonth() === now.getMonth() && r.createdAt.getFullYear() === now.getFullYear());
  const monthTotal = monthReceipts.reduce((s, r) => s + r.total, 0);
  $("#statMonthTotal").textContent = formatEuro(monthTotal);
  $("#statReceiptCount").textContent = allReceipts.length;

  const catTotals = {};
  monthReceipts.forEach(r => r.items.forEach(i => {
    const name = getCatName(i.categoryId);
    catTotals[name] = (catTotals[name] || 0) + i.price;
  }));
  const topCat = Object.entries(catTotals).sort((a, b) => b[1] - a[1])[0];
  $("#statTopCategory").textContent = topCat ? topCat[0] : "–";

  renderPieChart("chartCategoryPie", catTotals);

  const listEl = $("#recentReceiptsList");
  listEl.innerHTML = "";
  allReceipts.slice(0, 8).forEach(r => {
    const cats = [...new Set(r.items.map(i => getCatName(i.categoryId)))];
    const div = document.createElement("div");
    div.className = "receipt-item";
    div.innerHTML = `
      <div class="receipt-item-row">
        <span class="receipt-item-name">${formatDate(r.createdAt)}</span>
        <span class="receipt-item-price">${formatEuro(r.total)}</span>
      </div>
      <div class="receipt-item-meta">${r.items.length} Artikel</div>
      <div class="receipt-item-cats">${cats.map(c => `<span class="cat-pill">${escapeHtml(c)}</span>`).join("")}</div>
    `;
    listEl.appendChild(div);
  });
  if (allReceipts.length === 0) {
    listEl.innerHTML = `<p class="hint-text">Noch keine Einträge gespeichert. Leg los mit "Neuer Eintrag"!</p>`;
  }
}

const CHART_COLORS = ["#2F6B4F", "#E2A63B", "#C1503F", "#6B6152", "#7A9E7E", "#D4B483", "#4A6FA5", "#8E6C88", "#B5651D", "#3E7C7C"];

let chartInstances = {};
function destroyChart(id) {
  if (chartInstances[id]) { chartInstances[id].destroy(); delete chartInstances[id]; }
}

function renderPieChart(canvasId, dataObj) {
  destroyChart(canvasId);
  const ctx = $(`#${canvasId}`);
  if (!ctx) return;
  const labels = Object.keys(dataObj);
  const values = Object.values(dataObj);
  if (labels.length === 0) return;
  chartInstances[canvasId] = new Chart(ctx, {
    type: "pie",
    data: { labels, datasets: [{ data: values, backgroundColor: CHART_COLORS }] },
    options: { responsive: true, plugins: { legend: { position: "bottom", labels: { font: { family: "Karla" } } } } }
  });
}

function renderAllCharts() {
  const catTotals = {};
  allReceipts.forEach(r => r.items.forEach(i => {
    const name = getCatName(i.categoryId);
    catTotals[name] = (catTotals[name] || 0) + i.price;
  }));
  destroyChart("chartBarCategory");
  const barCtx = $("#chartBarCategory");
  if (barCtx) {
    chartInstances["chartBarCategory"] = new Chart(barCtx, {
      type: "bar",
      data: {
        labels: Object.keys(catTotals),
        datasets: [{ label: "Ausgaben (€)", data: Object.values(catTotals), backgroundColor: "#2F6B4F" }]
      },
      options: { responsive: true, plugins: { legend: { display: false } } }
    });
  }

  const monthTotals = {};
  allReceipts.forEach(r => {
    const key = `${r.createdAt.getFullYear()}-${String(r.createdAt.getMonth() + 1).padStart(2, "0")}`;
    monthTotals[key] = (monthTotals[key] || 0) + r.total;
  });
  const sortedMonths = Object.keys(monthTotals).sort();
  destroyChart("chartLineTime");
  const lineCtx = $("#chartLineTime");
  if (lineCtx) {
    chartInstances["chartLineTime"] = new Chart(lineCtx, {
      type: "line",
      data: {
        labels: sortedMonths,
        datasets: [{ label: "Ausgaben (€)", data: sortedMonths.map(m => monthTotals[m]), borderColor: "#2F6B4F", backgroundColor: "rgba(47,107,79,0.15)", fill: true, tension: 0.3 }]
      },
      options: { responsive: true, plugins: { legend: { display: false } } }
    });
  }

  destroyChart("chartDoughnutAll");
  const donutCtx = $("#chartDoughnutAll");
  if (donutCtx && Object.keys(catTotals).length > 0) {
    chartInstances["chartDoughnutAll"] = new Chart(donutCtx, {
      type: "doughnut",
      data: { labels: Object.keys(catTotals), datasets: [{ data: Object.values(catTotals), backgroundColor: CHART_COLORS }] },
      options: { responsive: true, plugins: { legend: { position: "bottom" } } }
    });
  }
}

/* ==========================================================================
   VERWALTEN: Einzelne Artikel oder ganze Einkäufe löschen
   ========================================================================== */

function renderManageList() {
  const el = $("#manageList");
  el.innerHTML = "";
  if (allReceipts.length === 0) {
    el.innerHTML = `<p class="hint-text">Noch keine Einträge vorhanden.</p>`;
    return;
  }
  allReceipts.forEach(r => {
    const entry = document.createElement("div");
    entry.className = "manage-entry";
    entry.dataset.id = r.id;

    const header = document.createElement("div");
    header.className = "manage-entry-header";
    header.innerHTML = `
      <div>
        <div class="manage-entry-title">${formatDate(r.createdAt)}</div>
        <div class="manage-entry-sub">${r.items.length} Artikel</div>
      </div>
      <div class="manage-entry-right">
        <span class="manage-entry-total">${formatEuro(r.total)}</span>
        <span class="chevron">▶</span>
      </div>
    `;
    header.addEventListener("click", () => entry.classList.toggle("open"));

    const body = document.createElement("div");
    body.className = "manage-entry-body";

    if (r.imageBase64) {
      const img = document.createElement("img");
      img.className = "manage-entry-image";
      img.src = base64ToDataUrl(r.imageBase64, r.imageMime);
      img.alt = "Beleg-Foto";
      body.appendChild(img);
    }

    r.items.forEach((item, idx) => {
      const row = document.createElement("div");
      row.className = "manage-item-row";
      row.innerHTML = `
        <div class="manage-item-info">
          <span class="manage-item-name">${escapeHtml(item.name)}</span>
          <span class="manage-item-cat">${escapeHtml(getCatName(item.categoryId))}</span>
        </div>
        <span class="manage-item-price">${formatEuro(item.price)}</span>
        <button class="manage-item-delete" title="Artikel löschen">✕</button>
      `;
      row.querySelector(".manage-item-delete").addEventListener("click", async (ev) => {
        ev.stopPropagation();
        if (!confirm(`"${item.name}" wirklich löschen?`)) return;
        await deleteSingleItem(r.id, idx);
      });
      body.appendChild(row);
    });

    const deleteAllBtn = document.createElement("button");
    deleteAllBtn.className = "manage-entry-delete-all";
    deleteAllBtn.textContent = "🗑 Ganzen Einkauf löschen";
    deleteAllBtn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      if (!confirm("Diesen kompletten Einkauf wirklich löschen?")) return;
      await deleteWholeReceipt(r.id);
    });
    body.appendChild(deleteAllBtn);

    entry.appendChild(header);
    entry.appendChild(body);
    el.appendChild(entry);
  });
}

async function deleteWholeReceipt(receiptId) {
  try {
    await db.collection("receipts").doc(receiptId).delete();
    await refreshAllData();
    renderManageList();
  } catch (err) {
    console.error(err);
    alert("Fehler beim Löschen: " + err.message);
  }
}

async function deleteSingleItem(receiptId, itemIndex) {
  try {
    const receipt = allReceipts.find(r => r.id === receiptId);
    if (!receipt) return;
    const newItems = receipt.items.filter((_, idx) => idx !== itemIndex);
    if (newItems.length === 0) {
      // Letzter Artikel gelöscht -> ganzen Eintrag entfernen
      await deleteWholeReceipt(receiptId);
      return;
    }
    const newTotal = newItems.reduce((s, i) => s + i.price, 0);
    await db.collection("receipts").doc(receiptId).update({
      items: newItems.map(i => ({ name: i.name, categoryId: i.categoryId, price: i.price })),
      total: newTotal
    });
    await refreshAllData();
    renderManageList();
  } catch (err) {
    console.error(err);
    alert("Fehler beim Löschen: " + err.message);
  }
}

/* ==========================================================================
   KI-CHAT
   ========================================================================== */

function buildSpendingSummary() {
  const catTotals = {};
  const monthTotals = {};
  allReceipts.forEach(r => {
    const mKey = `${r.createdAt.getFullYear()}-${String(r.createdAt.getMonth() + 1).padStart(2, "0")}`;
    monthTotals[mKey] = (monthTotals[mKey] || 0) + r.total;
    r.items.forEach(i => {
      const name = getCatName(i.categoryId);
      catTotals[name] = (catTotals[name] || 0) + i.price;
    });
  });
  return {
    anzahlEintraege: allReceipts.length,
    gesamtAusgaben: allReceipts.reduce((s, r) => s + r.total, 0),
    ausgabenProKategorie: catTotals,
    ausgabenProMonat: monthTotals,
    letzteEintraege: allReceipts.slice(0, 15).map(r => ({
      datum: formatDate(r.createdAt),
      summe: r.total,
      artikel: r.items.map(i => `${i.name} (${getCatName(i.categoryId)}, ${i.price}€)`)
    }))
  };
}

function addChatMessage(text, who) {
  const div = document.createElement("div");
  div.className = `chat-msg chat-msg-${who}`;
  div.textContent = text;
  $("#chatMessages").appendChild(div);
  $("#chatMessages").scrollTop = $("#chatMessages").scrollHeight;
}

$("#chatForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = $("#chatInput");
  const question = input.value.trim();
  if (!question) return;
  addChatMessage(question, "user");
  input.value = "";

  if (!getGroqKey()) {
    addChatMessage("Bitte trage zuerst deinen Groq API-Key ein (oben in app.js oder unter Einstellungen).", "bot");
    return;
  }

  addChatMessage("💭 …", "bot");
  const thinkingEl = $("#chatMessages").lastElementChild;

  try {
    const summary = buildSpendingSummary();
    const systemPrompt = `Du bist ein hilfreicher Finanz-Assistent für eine Haushaltskasse. Hier sind die aktuellen Ausgabendaten als JSON:
${JSON.stringify(summary)}
Beantworte die Frage des Nutzers präzise, freundlich und auf Deutsch, basierend auf diesen Daten. Nenne konkrete Beträge in Euro wenn möglich. Wenn die Daten nicht ausreichen, sag das ehrlich.`;

    const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${getGroqKey()}` },
      body: JSON.stringify({
        model: GROQ_CHAT_MODEL,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: question }
        ],
        temperature: 0.4,
        max_tokens: 600
      })
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}: ${await resp.text()}`);
    const data = await resp.json();
    thinkingEl.textContent = data.choices[0].message.content;
  } catch (err) {
    console.error(err);
    thinkingEl.textContent = "Fehler bei der Anfrage: " + err.message;
  }
});

/* ==========================================================================
   START
   ========================================================================== */

(function init() {
  showScreen("loginScreen");
})();
