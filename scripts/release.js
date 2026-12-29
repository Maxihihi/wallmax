'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const requestedBump = process.argv[2] || 'patch';
const run = (args, options = {}) => {
  const result = execFileSync('git', args, {
    cwd: root,
    encoding: options.inherit ? undefined : 'utf8',
    stdio: options.inherit ? 'inherit' : ['ignore', 'pipe', 'pipe']
  });
  return options.inherit ? '' : String(result).trimEnd();
};
const fail = (message) => { console.error(`Release abgebrochen: ${message}`); process.exit(1); };
const parseVersion = (value) => {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value);
  if (!match) fail(`Ungültige Version „${value}“. Nutze z. B. 1.6.5 oder patch, minor, major.`);
  return match.slice(1).map(Number);
};
const bumpVersion = (version, bump) => {
  const [major, minor, patch] = parseVersion(version);
  if (bump === 'patch') return `${major}.${minor}.${patch + 1}`;
  if (bump === 'minor') return `${major}.${minor + 1}.0`;
  if (bump === 'major') return `${major + 1}.0.0`;
  parseVersion(bump);
  return bump;
};

try {
  const pkgPath = path.join(root, 'package.json');
  const lockPath = path.join(root, 'package-lock.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));

  const branch = run(['branch', '--show-current']);
  if (branch !== 'main') fail(`Du bist auf „${branch || 'detached HEAD'}“. Wechsle zuerst auf main.`);
  const origin = run(['remote', 'get-url', 'origin']);
  if (!/^https:\/\/github\.com\/Maxihihi\/wallmax(?:\.git)?$/i.test(origin) && !/^git@github\.com:Maxihihi\/wallmax(?:\.git)?$/i.test(origin)) {
    fail(`origin zeigt auf ein anderes Repository: ${origin}`);
  }

  console.log('Prüfe, ob main aktuell ist ...');
  run(['fetch', 'origin', 'main', '--tags'], { inherit: true });
  if (run(['rev-parse', 'HEAD']) !== run(['rev-parse', 'origin/main'])) {
    fail('Dein main stimmt nicht mit origin/main überein. Synchronisiere zuerst.');
  }

  const nextVersion = bumpVersion(pkg.version, requestedBump);
  const tag = `v${nextVersion}`;
  if (run(['tag', '--list', tag]) || run(['ls-remote', '--tags', 'origin', `refs/tags/${tag}`])) {
    fail(`${tag} existiert bereits. Erhöhe die Version erneut.`);
  }

  pkg.version = nextVersion;
  lock.version = nextVersion;
  lock.packages = lock.packages || {};
  lock.packages[''] = { ...lock.packages[''], version: nextVersion };
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
  fs.writeFileSync(lockPath, JSON.stringify(lock, null, 2) + '\n');

  console.log(`Committe alle Projektänderungen für Wallmax ${tag} ...`);
  run(['add', '-A'], { inherit: true });
  run(['commit', '-m', `Release Wallmax ${tag}`], { inherit: true });
  console.log('Pushe den Release-Commit auf main ...');
  run(['push', 'origin', 'main'], { inherit: true });

  console.log(`Erstelle Tag ${tag} ...`);
  run(['tag', '-a', tag, '-m', `Wallmax ${tag}`], { inherit: true });
  try {
    run(['push', 'origin', tag], { inherit: true });
  } catch (error) {
    try { run(['tag', '-d', tag], { inherit: true }); } catch { /* ursprünglichen Push-Fehler zeigen */ }
    throw error;
  }

  console.log(`Tag ${tag} wurde gepusht.`);
  console.log('GitHub Actions baut den Windows-Installer und erstellt den GitHub Release.');
  console.log(`Actions: https://github.com/Maxihihi/wallmax/actions/workflows/build.yml?query=branch%3A${tag}`);
  console.log(`Release: https://github.com/Maxihihi/wallmax/releases/tag/${tag}`);
} catch (error) {
  if (error && error.message && error.message.startsWith('Release abgebrochen:')) process.exit(1);
  console.error('Release abgebrochen: Git-Operation fehlgeschlagen. Prüfe Verbindung, Berechtigungen und Git-Ausgabe.');
  if (error && error.stderr) process.stderr.write(String(error.stderr));
  process.exit(1);
}
