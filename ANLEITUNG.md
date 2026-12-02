# Wallmax: Anleitung für Worker, Discord-Bot und App

## Stand dieser Lieferung
**Fertig und getestet**
- Cloudflare Worker: Discord-Login (nur `identify`), Sitzungen und Geräte, Privatsphäre-Schalter, Online-Liste, Ankündigungen, Sperren, Admin-Verwaltung, Bot-Schnittstelle, Konto löschen
- Bot-Modul `wallmaxapi.js` für Flufy
- App 1.3.0: Login-Pflicht mit Discord (Login-Fenster mit Lizenz und Datenschutz), Startseite (Infos, Ankündigungen, kompakte Online-Liste), Mein Account (Geräte, fremde Geräte abmelden, Online-Liste ausblenden, Konto löschen), Verwaltung für Admins (Ankündigungen, Nutzer sperren und entsperren, Einstellungen, weitere Admins), Cursor-Tab, Discord-Status mit `wallmax_logo`, `config.json`

**Noch nicht gebaut**
Profile-Tab, Sprachumschaltung Deutsch/Englisch, Glas-Design, Wetter-Effekte in der Oberfläche, Taskleisten-Stil, GPU- und Temperatur-Werte, CPU-Feinschliff.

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

Veröffentlichen wie bisher: Version in `package.json` erhöhen, dann `npm run release`.

## Sicherheit
- `DISCORD_CLIENT_SECRET` und `BOT_API_KEY` stehen nur in Cloudflare Secrets beziehungsweise in der Bot-Config. Nie in die App, nie ins Repo.
- Die App enthält weder Secret noch Schlüssel. Die Anmeldung läuft über den Worker mit PKCE.
- Der Worker speichert Discord-ID, Benutzername, Anzeigename, Avatar-Hash, Gerätename, Betriebssystem, App-Version und Zeitpunkte. Keine E-Mails, keine IP-Adressen.
- Kostenlose D1-Grenze: etwa 100.000 Schreibzugriffe pro Tag. Bei einem Heartbeat alle 120 Sekunden reicht das für rund 140 Nutzer, die Wallmax den ganzen Tag offen haben.
- Eine Login-Pflicht in einer lokal laufenden App ist nur eine weiche Sperre: Wer den Code ändert, kann sie umgehen. Der Worker sperrt aber verlässlich alles, was Server-Daten braucht (Online-Liste, Ankündigungen, Verwaltung).
- Datenschutzerklärung: Sobald Leute sich anmelden, verarbeitest du personenbezogene Daten. Ergänze deine Kontaktangaben in `legalContact` und lass die Texte vor der Veröffentlichung gegenlesen.
