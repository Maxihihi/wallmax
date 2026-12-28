'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const run = (args, options = {}) => {
  const result = execFileSync('git', args, {
    cwd: root,
    encoding: options.inherit ? undefined : 'utf8',
    stdio: options.inherit ? 'inherit' : ['ignore', 'pipe', 'pipe']
  });
  return options.inherit ? '' : String(result).trimEnd();
};
const fail = (message) => { console.error(`Release abgebrochen: ${message}`); process.exit(1); };
const readHeadJson = (file) => JSON.parse(run(['show', `HEAD:${file}`]));
const normalizePackage = (value) => ({ ...value, version: '__VERSION__' });
const normalizeLock = (value) => ({ ...value, version: '__VERSION__', packages: { ...value.packages, '': { ...value.packages?.[''], version: '__VERSION__' } } });

try {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  if (!/^\d+\.\d+\.\d+$/.test(pkg.version)) fail('package.json braucht eine feste Version wie 1.6.2.');

  const branch = run(['branch', '--show-current']);
  if (branch !== 'main') fail(`Du bist auf „${branch || 'detached HEAD'}“. Wechsle zuerst auf main.`);
  const origin = run(['remote', 'get-url', 'origin']);
  if (!/^https:\/\/github\.com\/Maxihihi\/wallmax(?:\.git)?$/i.test(origin) && !/^git@github\.com:Maxihihi\/wallmax(?:\.git)?$/i.test(origin)) {
    fail(`origin zeigt auf ein anderes Repository: ${origin}`);
  }
  const status = run(['status', '--porcelain=v1', '--untracked-files=all']);
  const changedPaths = status ? status.split(/\r?\n/).map((line) => line.slice(3)) : [];
  if (changedPaths.some((file) => !['package.json', 'package-lock.json'].includes(file))) {
    fail('Es gibt weitere Änderungen. Committe und pushe diese zuerst; nur Versionsänderungen werden hier automatisch übernommen.');
  }

  console.log('Prüfe, ob main aktuell ist ...');
  run(['fetch', 'origin', 'main', '--tags'], { inherit: true });
  if (run(['rev-parse', 'HEAD']) !== run(['rev-parse', 'origin/main'])) {
    fail('Dein main stimmt nicht mit origin/main überein. Pushe oder synchronisiere zuerst.');
  }

  const tag = `v${pkg.version}`;
  if (run(['tag', '--list', tag])) fail(`${tag} existiert bereits. Erhöhe zuerst die Version.`);

  const headPackage = readHeadJson('package.json');
  const headLock = readHeadJson('package-lock.json');
  if (JSON.stringify(normalizePackage(pkg)) !== JSON.stringify(normalizePackage(headPackage))) {
    fail('In package.json darf für diesen Befehl nur die Versionsnummer geändert werden.');
  }
  if (JSON.stringify(normalizeLock(lock)) !== JSON.stringify(normalizeLock(headLock))) {
    fail('In package-lock.json darf für diesen Befehl nur die Versionsnummer geändert werden.');
  }

  lock.version = pkg.version;
  lock.packages[''].version = pkg.version;
  fs.writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify(lock, null, 2) + '\n');

  if (changedPaths.length || pkg.version !== headPackage.version) {
    console.log(`Übernehme Version ${pkg.version} in package.json und package-lock.json ...`);
    run(['add', 'package.json', 'package-lock.json'], { inherit: true });
    run(['commit', '-m', `Prepare Wallmax ${tag} release`], { inherit: true });
    console.log('Pushe den Release-Commit auf main ...');
    run(['push', 'origin', 'main'], { inherit: true });
  }

  console.log(`Erstelle Tag ${tag} ...`);
  run(['tag', '-a', tag, '-m', `Wallmax ${tag}`], { inherit: true });
  try {
    run(['push', 'origin', tag], { inherit: true });
  } catch (error) {
    try { run(['tag', '-d', tag], { inherit: true }); } catch { /* ursprünglichen Push-Fehler zeigen */ }
    throw error;
  }

  console.log(`Tag ${tag} wurde gepusht.`);
  console.log('GitHub Actions baut jetzt den Windows-Installer und erstellt den GitHub Release.');
  console.log('Nach dem erfolgreichen Release findet Wallmax ihn unter „Nach Updates suchen“.');
  console.log(`Actions: https://github.com/Maxihihi/wallmax/actions/workflows/build.yml?query=branch%3A${tag}`);
  console.log(`Release: https://github.com/Maxihihi/wallmax/releases/tag/${tag}`);
} catch (error) {
  if (error && error.message && error.message.startsWith('Release abgebrochen:')) process.exit(1);
  console.error('Release abgebrochen: Git-Operation fehlgeschlagen. Prüfe Verbindung, Berechtigungen und Git-Ausgabe.');
  if (error && error.stderr) process.stderr.write(String(error.stderr));
  process.exit(1);
}
