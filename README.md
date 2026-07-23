# Mamas Scheine 🧾

Eine kleine private Web-App für die Ausgaben-Analyse: Kaufbelege fotografieren, per KI (Groq) automatisch in Artikel + Kategorie + Preis zerlegen lassen, und die Ausgaben in Diagrammen auswerten. Läuft komplett im Browser, Daten liegen in Firebase Firestore.

## 1. Firebase einrichten (einmalig)

1. Gehe zur [Firebase Console](https://console.firebase.google.com/) → Projekt **mamaihrescheine** öffnen.
2. **Authentication** → Tab "Sign-in method" → **Anonym** aktivieren. (Falls du das nicht machst, funktioniert die App im Firestore-"Testmodus" trotzdem — die App merkt das automatisch und blockiert nicht.)
3. **Firestore Database** → Datenbank erstellen (falls noch nicht geschehen).
4. Tab **Regeln** → folgendes einfügen und veröffentlichen:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if request.auth != null;
    }
  }
}
```

> Falls euer Projekt aktuell im **Testmodus** läuft (zeitlich befristete offene Regeln), funktioniert die App auch ohne obige Regel — aber nur bis das Testmodus-Datum abläuft. Danach unbedingt obige Regel setzen, sonst geht gar nichts mehr.

**Firebase Storage wird NICHT benötigt** — Fotos werden verkleinert und direkt als Text (Base64) in Firestore gespeichert. Das war vermutlich auch die Ursache für frühere Verbindungsfehler, falls Storage im Projekt nicht eingerichtet war.

## 2. Groq API-Key besorgen

1. Auf [console.groq.com](https://console.groq.com/) registrieren (kostenlos).
2. **API Keys** → neuen Key erstellen, kopieren.
3. Zwei Möglichkeiten, ihn einzutragen:
   - **Fest im Code** (praktisch, wenn nur du die App nutzt): in `app.js` ganz oben `const GROQ_API_KEY = "";` → deinen Key zwischen die Anführungszeichen einfügen.
   - **Lokal im Browser**: in der App unter **Einstellungen → Groq API-Key** einfügen. Bleibt nur in diesem Browser gespeichert (localStorage), jede Person müsste ihn dann selbst eintragen.

⚠️ Groq ändert sein Modell-Lineup öfter. Falls die Analyse mit einer Fehlermeldung wie `model_decommissioned` fehlschlägt, in `app.js` ganz oben die Konstanten `GROQ_VISION_MODEL`, `GROQ_VISION_MODEL_FALLBACK` bzw. `GROQ_CHAT_MODEL` auf ein aktuelles Modell von der [Groq-Modellliste](https://console.groq.com/docs/models) anpassen.

## 3. Auf GitHub Pages hosten (kostenlos)

1. Neues GitHub-Repo erstellen, z.B. `mama-scheine`.
2. Alle Dateien aus diesem Ordner (`index.html`, `style.css`, `app.js`, `firebase-config.js`, `README.md`) hochladen/pushen.
3. Im Repo → **Settings → Pages** → Source **"Deploy from a branch"**, Branch `main`, Ordner `/ (root)` → Speichern.
4. Nach 1–2 Minuten ist die Seite unter `https://DEINUSERNAME.github.io/mama-scheine/` erreichbar.

## 4. Erste Anmeldung

- Erststart-Passwort: **MAMA75**
- Direkt danach **muss** ein neues, eigenes Passwort gesetzt werden.
- Passwort **vergessen?** → in den **Einstellungen** gibt es "Passwort zurücksetzen". Das setzt es zurück auf MAMA75, meldet dich sofort ab, und beim nächsten Login mit MAMA75 muss wieder ein neues Passwort vergeben werden.

## Die 10 Kategorien

Lebensmittel · Getränke · Drogerie & Kosmetik · Haushalt & Reinigung · Kleidung & Schuhe · Gesundheit & Apotheke · Elektronik & Technik · Freizeit & Hobby · Restaurant & Café · Sonstiges

Diese 10 Kategorien sind fest (können nicht gelöscht oder neue erstellt werden), aber **umbenennbar** unter **Einstellungen → Kategorien umbenennen**. Alte Artikel bleiben dabei in derselben Kategorie — nur der Anzeigename ändert sich für alle (auch bereits gespeicherte) Artikel dieser Kategorie.

## Funktionen im Überblick

- 📱 Mobile-optimiert, klappbare Sidebar auf Desktop & Mobile
- 📷 Beleg fotografieren oder Bild hochladen — wird automatisch verkleinert und als Base64 in Firestore gespeichert, beim Anzeigen wieder in ein Bild zurückverwandelt
- ✨ Automatische Analyse per Groq-KI (Vision-Modell): erkennt jeden Artikel mit Name, Kategorie, Preis
- 📝 Alternativ: komplett manueller Eintrag ohne Foto (Grund/Bezeichnung, Kategorie, Betrag frei wählbar)
- ✏️ Ergebnis vor dem Speichern prüfen/anpassen
- 🗑️ Eigener "Verwalten"-Tab: einzelne Artikel oder ganze Einkäufe wieder löschen
- 📊 Übersicht & Diagramme (Kreis-, Balken-, Verlaufs-Diagramm) über Chart.js
- 💬 KI-Chat, der Fragen zu den eigenen Ausgaben beantwortet
- 🔐 Eigenes Passwort-System (gehasht, SHA-256), erzwungene Änderung beim ersten Login, Zurücksetzen jederzeit möglich in den Einstellungen
- 🏷️ 10 feste, aber umbenennbare Kategorien
