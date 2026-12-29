# Wallmax: Anleitung für Worker, Discord-Bot und App

## Stand dieser Lieferung
**Fertig und getestet**
- Cloudflare Worker (Version 2): Anmeldung mit Discord (nur `identify`) oder mit Benutzername und Passwort, Profile (Name, Kurztext, Farbe), Passwort ändern und durch Admins zurücksetzen, Sperre nach Fehlversuchen, Sitzungen und Geräte, Privatsphäre-Schalter, Online-Liste, Ankündigungen, Sperren, Admin-Verwaltung, Bot-Schnittstelle, Konto löschen
- Bot-Modul `wallmaxapi.js` für Flufy
- App 1.9.0: Wetter-Effekte in der App (Regen, Schnee, Gewitter, Sonne, Wolken, Nebel, Sterne; Stadtsuche, °C/°F, Intervall, Vorschau; abschaltbar), Deutsch und Englisch (Oberfläche, Tray-Menü, Dialoge, Discord-Status, Wallpaper-Widgets; pro Profil gespeichert, beim ersten Start passend zu Windows), Lokale Profile (Tab „Profile“), Glas-Design (abschaltbar), Taskleisten-Stil (Durchsichtig, Unschärfe, Acryl, Abgedunkelt, eigene Tönung; wirkt auf Windows 10 und frühem Windows 11, ab Windows 11 22H2 meist nicht mehr, dort empfiehlt Wallmax TranslucentTB), Login-Pflicht mit Discord oder mit Benutzername und Passwort (Login-Fenster mit Lizenz und Datenschutz, Konto erstellen), eigenes Profil (Anzeigename, Kurztext, Farbe), Passwort ändern, Einmal-Passwort nach Reset durch einen Admin, Startseite (Infos, Ankündigungen, kompakte Online-Liste), Mein Account (Geräte, fremde Geräte abmelden, Online-Liste ausblenden, Konto löschen), Verwaltung für Admins (Ankündigungen, Nutzer sperren und entsperren, Einstellungen, weitere Admins), Cursor-Tab, Discord-Status mit `wallmax_logo`, `config.json`

**Noch nicht gebaut**
GPU- und Temperatur-Werte, CPU-Feinschliff.

**Zum Wetter:** Die Wetter-Effekte sind standardmäßig an. Dafür holt die App alle 30 Minuten das Wetter von open-meteo.com (mit dem auf drei Stellen gerundeten Standort, Voreinstellung Berlin). Unter Einstellungen, Wetter lässt sich das abschalten, der Ort ändern und das Intervall einstellen.

**Zur Sprache:** Alle Texte der App sind deutsch geschrieben, Englisch kommt aus einer Übersetzungsliste (`src/shared/i18n-en.js`). Ein Text, der dort fehlt, bleibt deutsch. Namen und Texte, die Nutzer selbst eingeben (Wallpaper-Namen, Ankündigungen, Profil-Kurztexte), werden nie übersetzt. Anleitung, README und Website sind weiter deutsch.

**WICHTIG zum Testen:** Die App verlangt jetzt die Anmeldung. Solange dein Worker noch nicht läuft, setzt du in der `config.json` der App `"authRequired": false`. Sonst zeigt Wallmax nur das Login-Fenster und keine Wallpaper. Nach dem Deployment des Workers stellst du es wieder auf `true`.

---------------------------------------------------------------------

## Teil 1: Discord Developer Portal
Öffne https://discord.com/developers/applications und wähle die Anwendung **WallMax SYSTEM** (ID `1571069063927439480`).

1. **OAuth2 → Redirects → Add Redirect**:
   `https://api-wm.maxihihi-officall.workers.dev/auth/callback`
   Dann **Save Changes** (unten).
2. **OAuth2 → Client Secret → Reset Secret**. Kopiere den Wert sofort, er wird nur einmal angezeigt. Das ist das Secret `DISCORD_CLIENT_SECRET`.
3. **Rich Presence → Art Assets**: Dein Bild `wallmax_logo` ist schon hochgeladen. Optional lädst du `play` und `pause` aus `discord-assets.zip` hoch. Ohne diese beiden zeigt Discord nur kein kleines Symbol an.
4. Du brauchst **keinen** Bot-Token für den Worker. Der Worker fragt nur den Scope `identify` ab, niemals `email`.

## Teil 2: Cloudflare Worker deployen
Voraussetzung: Node.js 18 oder neuer, ein kostenloser Cloudflare-Account.

```
cd wallmax-worker
npm install
npx wrangler login
npx wrangler d1 create wallmax-db
```
Der letzte Befehl gibt eine **database_id** aus. Trage sie in `wrangler.toml` bei `database_id` ein.

```
npx wrangler d1 execute wallmax-db --remote --file=schema.sql
npx wrangler secret put DISCORD_CLIENT_SECRET
npx wrangler secret put BOT_API_KEY
npx wrangler deploy
```
- Bei `DISCORD_CLIENT_SECRET` fügst du das Secret aus Teil 1 ein.
- `BOT_API_KEY` ist ein langes Passwort, das nur Worker und Bot kennen (mindestens 16 Zeichen). Erzeugen:
  `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
- Nach `deploy` zeigt wrangler die Adresse. Öffne `<Adresse>/health`. Es muss `{"name":"wallmax-api","ok":true}` erscheinen.
- Weicht die Adresse von `https://api-wm.maxihihi-officall.workers.dev` ab (der Teil `maxihihi-officall` ist dein workers.dev-Name), änderst du sie an drei Stellen: `WORKER_URL` in `wrangler.toml`, den Redirect im Discord Developer Portal und `workerUrl` in der `config.json` der App.
- Tests auf deinem PC (Node 22 nötig): `npm test`

Änderungen an `wrangler.toml` oder `index.js` bringst du mit `npx wrangler deploy` online.

## Teil 3: Modul in Flufy einbinden
1. Kopiere `src/wallmaxapi.js` in den Ordner `src` deines Bots.
2. In deiner `index.js` fügst du `require('./src/wallmaxapi'),` bei `modules` hinzu (siehe Beispiel in der README des Moduls).
3. Öffne die `config.json` des Bots und ergänze den Block `wallmaxapi` (Vorlage: `config.wallmaxapi.example.json`). `apiKey` ist **derselbe Wert wie `BOT_API_KEY`** im Worker. Die Datei gehört nicht ins öffentliche Repo.
4. Bot neu starten. Er registriert den Befehl `/wallmax` als Server-Befehl (wenn `guildId` gesetzt ist) oder global. Der Bot braucht beim Einladen den Scope `applications.commands`.
5. Befehle: `/wallmax status`, `online`, `announce`, `announcements`, `delete`, `ban`, `unban`, `user`. Nur die Discord-IDs aus `adminUserIds` (immer inklusive `1479924807167508661`) und Rollen aus `adminRoleIds` dürfen sie benutzen. Antworten sind nur für den Absender sichtbar.

Ich kenne den Aufbau deiner anderen Module (`src/bot`, `createBot`) nicht. Das Modul ist deshalb so gebaut, dass es als Funktion `(client, ctx)` und über `init/setup/register` aufrufbar ist und zusätzlich `commands` bereitstellt. Falls Flufy es nicht lädt, schick mir bitte eine vorhandene Datei, zum Beispiel `src/welcome.js`.

## Teil 4: App
```
npm install
npm start
```
Alle festen Werte stehen in `config.json` im Hauptordner:
- `workerUrl`, `authRequired`, `heartbeatSeconds`, `offlineGraceDays`
- `discordClientId` (1571069063927439480, gleiche Anwendung wie beim Login), `discordInvite`, `discordDownloadUrl`
- `discordLargeImage` (`wallmax_logo`), `discordSmallPlay`, `discordSmallPause` (leer lassen, wenn du die Bilder nicht hochlädst)
- `defaultAdminId` (1479924807167508661), `legalContact`

Veröffentlichen: `npm run release`. Der Befehl erhöht standardmäßig die Patch-Version, übernimmt alle Projektänderungen, pusht Commit und Tag und startet dadurch den GitHub Actions Release-Build. Für eine Minor- oder Major-Version: `npm run release -- minor` beziehungsweise `npm run release -- major`.

## Anmeldearten und Konten (neu)
Neben Discord gibt es jetzt **Konten mit Benutzername und Passwort**. Beides läuft über denselben Worker, du musst nichts Neues anlegen.
- **Einstellen** in `wrangler.toml`: `LOGIN_METHODS` (`"discord,password"`, nur `"discord"` oder nur `"password"`), `ALLOW_REGISTRATION` (`"false"` schließt die Registrierung) und optional `MAX_USERS`.
- **Benutzername:** 3 bis 20 Zeichen (a bis z, 0 bis 9, Unterstrich), egal ob groß oder klein. Namen wie `admin` oder `wallmax` sind reserviert.
- **Passwort:** mindestens 8 Zeichen, nicht zu einfach und ohne den eigenen Benutzernamen. Gespeichert wird nur ein Hash (PBKDF2-SHA256, 100.000 Durchläufe, zufälliges Salz), nie das Passwort selbst.
- **Fehlversuche:** Nach 5 falschen Passwörtern ist der Benutzername 1 Minute gesperrt, bei weiteren Fehlern 2, 4, 8 ... bis höchstens 1 Stunde. Das schützt vor Erraten, kann aber auch von Fremden ausgelöst werden, um ein Konto kurz zu blockieren.
- **Profil:** Anzeigename (bis 32 Zeichen), Kurztext (bis 160 Zeichen) und Farbe. Das gilt auch für Discord-Nutzer, ihr selbst gewählter Name bleibt bei jeder Anmeldung erhalten.
- **Passwort vergessen:** Es gibt absichtlich keine E-Mail. Ein Admin setzt im Tab „Verwaltung“ beim Nutzer ein Einmal-Passwort. Damit meldet sich der Nutzer an und muss sofort ein neues wählen. Bei Admin-Konten geht das nicht.
- **Wichtig (Cloudflare):** Das Passwort-Hashing braucht Rechenzeit. Im kostenlosen Workers-Plan sind nur 10 ms CPU pro Anfrage erlaubt. Ob 100.000 Durchläufe dort reichen, konnte ich nicht testen. Meldet Cloudflare beim Registrieren oder Anmelden den Fehler 1102 („Worker exceeded CPU time limit“), hast du zwei Möglichkeiten: den Plan „Workers Paid“ (etwa 5 US-Dollar im Monat) oder in `wrangler.toml` `PBKDF2_ITERATIONS` senken (zum Beispiel auf `"20000"`, das ist weniger sicher). Neue Konten nutzen dann den neuen Wert, bestehende behalten ihren.
- **Update einer bestehenden Datenbank:** Nichts zu tun. Der Worker ergänzt die neuen Spalten beim ersten Aufruf selbst. Danach `npx wrangler deploy` genügt.

## Sicherheit
- `DISCORD_CLIENT_SECRET` und `BOT_API_KEY` stehen nur in Cloudflare Secrets beziehungsweise in der Bot-Config. Nie in die App, nie ins Repo.
- Die App enthält weder Secret noch Schlüssel. Die Anmeldung läuft über den Worker mit PKCE.
- Der Worker speichert Discord-ID, Benutzername, Anzeigename, Avatar-Hash, Gerätename, Betriebssystem, App-Version und Zeitpunkte. Keine E-Mails, keine IP-Adressen.
- Kostenlose D1-Grenze: etwa 100.000 Schreibzugriffe pro Tag. Bei einem Heartbeat alle 120 Sekunden reicht das für rund 140 Nutzer, die Wallmax den ganzen Tag offen haben.
- Eine Login-Pflicht in einer lokal laufenden App ist nur eine weiche Sperre: Wer den Code ändert, kann sie umgehen. Der Worker sperrt aber verlässlich alles, was Server-Daten braucht (Online-Liste, Ankündigungen, Verwaltung).
- Datenschutzerklärung: Sobald Leute sich anmelden, verarbeitest du personenbezogene Daten. Ergänze deine Kontaktangaben in `legalContact` und lass die Texte vor der Veröffentlichung gegenlesen.
