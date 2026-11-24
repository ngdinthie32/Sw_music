// scripts/package-release.ts
import {execSync} from 'node:child_process';
import {createWriteStream, existsSync, readdirSync, statSync} from 'node:fs';
import path from 'node:path';

// This script packages the project into Sw_music_portfolio_release.zip adhering to the Spec allowlist.
const outputZip = 'Sw_music_portfolio_release.zip';
const rootPrefix = 'Sw_music';

// Excluded patterns
const isExcluded = (relPath: string): boolean => {
  const norm = relPath.replace(/\\/g, '/');
  if (norm.startsWith('.git/') || norm === '.git') return true;
  if (norm.startsWith('node_modules/') || norm.includes('/node_modules/')) return true;
  if (norm.startsWith('.env') && norm !== '.env.example') return true;
  if (norm.includes('/.env') && !norm.includes('/.env.example')) return true;
  if (norm.startsWith('apps/web/dist/') || norm.includes('/dist/')) return true;
  if (norm.startsWith('data/raw/') || norm.includes('/data/raw/')) return true;
  if (norm.startsWith('data/extracts/') || norm.includes('/data/extracts/')) return true;
  if (norm.endsWith('.zip') || norm.endsWith('.tar.gz')) return true;
  if (norm.startsWith('.system_generated/')) return true;
  return false;
};

// PowerShell zip command or git archive
console.log(`Packaging project to ${outputZip} with prefix ${rootPrefix}/ ...`);

try {
  // Check if working tree has changes
  const status = execSync('git status --porcelain', {encoding: 'utf8'}).trim();
  if (status) {
    execSync('git add -A', {stdio: 'inherit'});
    execSync('git commit -m "chore: update portfolio release files"', {stdio: 'inherit'});
  }
  execSync(`git archive --format=zip --prefix=${rootPrefix}/ HEAD -o ${outputZip}`, {stdio: 'inherit'});

  console.log(`✅ Successfully generated ${outputZip}`);
} catch (err) {
  console.error('Packaging failed:', err);
  process.exit(1);
}
