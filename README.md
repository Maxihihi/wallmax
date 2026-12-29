# Wallmax

Live-Wallpaper für Windows, gebaut mit Electron. Schwarz-weißes Design, Auto-Update über GitHub Releases.

## Starten (Entwicklung)
```
npm install
npm start
```

## Installer über GitHub Actions
Installer werden auf einem Windows-Runner von GitHub Actions gebaut, nicht lokal auf deinem PC.

- Jeder Push auf `main` baut `wallmax-setup.exe`. Das Artifact findest du im Actions-Lauf und kannst es dort 30 Tage lang herunterladen.
- `npm run release` erhöht standardmäßig die Patch-Version, übernimmt die Versionsnummer in `package-lock.json`, committed und pusht alle Projektänderungen sowie den passenden Tag. GitHub Actions baut daraufhin den Installer und veröffentlicht den GitHub Release samt Auto-Update-Dateien. Für einen Minor- oder Major-Sprung kannst du `npm run release -- minor` oder `npm run release -- major` verwenden.
- Über **Actions → Wallmax Windows Build → Run workflow** kannst du jederzeit einen Installer als Artifact bauen, ohne einen Release zu veröffentlichen.

Führe `npm run release` auf dem aktuellen Branch `main` aus. Der Befehl nimmt alle Änderungen mit, erhöht die Version und stößt den GitHub Actions Release-Build an. `.env`, `node_modules` und `dist` bleiben durch `.gitignore` ausgeschlossen. Nach erfolgreichem Release kann Wallmax es über „Nach Updates suchen“ finden.

## Discord (fest eingebaut)
In `src/main/config.js` stehen der Server-Link (`DISCORD_INVITE`) und die Application-ID (`DISCORD_CLIENT_ID`). Nutzer können beides nicht ändern. Solange die ID leer ist, bleibt der Discord-Status aus.

## Cursor
Der Tab „Cursor“ hat zwei Teile: Effekte um den Mauszeiger (ein unsichtbares Fenster über dem Desktop) und ein Pixel-Editor für eigene Windows-Mauszeiger (auch animiert). Beim Beenden stellt Wallmax den Windows-Standard wieder her.

## Anmeldung
Die App verlangt eine Anmeldung mit Discord (Worker nötig). Zum Testen ohne Worker: `"authRequired": false` in `config.json`.

## Anleitung für Worker und Bot
Siehe `ANLEITUNG.md`.

## Ordner
- `src/main` Hauptprozess (Fenster, Tray, Updates, Discord, Windows-Schnittstelle)
- `src/ui` Oberfläche
- `src/wallpaper` Wallpaper-Fenster (Bild, Video, HTML, Audio, Uhr)
- `assets` Logo und Tray-Icon, `build/icon.ico` App-Icon

## Probleme?
Einstellungen → Erweitert:
- **Diagnose**: zeigt Windows-Version, Aufbau des Desktops und das Ergebnis des Anhängens. Mit "Kopieren" kannst du den Text weitergeben.
- **Methode für den Desktop-Hintergrund**: Automatisch, Klassisch (Windows 10 / 11 bis 23H2) oder Raised Desktop (Windows 11 24H2 und neuer).
- **Kompatibilitätsmodus**: schaltet die Grafikbeschleunigung aus (danach Wallmax neu starten).
- **Protokolldatei**: enthält alle Fehler der App.

## .wallmax-Dateien
In der Bibliothek exportiert das Pfeil-Symbol am Wallpaper eine `name.wallmax`-Datei. Importieren geht über „Hinzufügen“, per Drag & Drop oder per Doppelklick auf die Datei (in der installierten Version). Bei HTML-Wallpapern wird nur die eine HTML-Datei mitgenommen, keine weiteren Bilder oder Skripte.

## Entdecken (Wallhaven)
Der Bereich „Entdecken“ durchsucht Wallhaven ohne Konto und ohne Key. Es werden nur jugendfreie Bilder angezeigt. Heruntergeladene Bilder landen in der Bibliothek und lassen sich nicht als .wallmax exportieren.

## Discord-Status (Rich Presence)
In `src/main/config.js` stehen Server-Link, Download-Link und Application-ID. Für Bilder im Status lädst du im Discord Developer Portal unter Rich Presence, Art Assets drei Bilder hoch (Dateien aus `discord-assets.zip`): `wallmax` (großes Bild), `play` und `pause` (kleine Symbole). Der Name der Discord-App erscheint als „Spielt ...“. Die Buttons sehen nur andere, dein eigener Client zeigt sie dir nicht.

## HTML-Wallpaper und die Maus
Wallmax schickt die Mausposition an HTML-Wallpaper:
```js
window.addEventListener('message', (e) => {
  if (e.data && e.data.wallmax === 'mouse') {
    // e.data.x und e.data.y gehen von 0 bis 1, e.data.w und e.data.h sind die Bildschirmgröße
  }
});
```
