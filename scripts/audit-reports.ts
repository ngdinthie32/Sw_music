import {deepStrictEqual, equal, ok} from 'node:assert/strict';
import {globSync, readFileSync} from 'node:fs';
import {createNotebook} from './generate-notebook';
import {notebookPath, numbersPath, queries, renderReport, reportPath, type ReportNumbers} from './report-numbers';

const snapshotBytes = readFileSync(numbersPath, 'utf8');
const snapshot = JSON.parse(snapshotBytes) as ReportNumbers;
equal(snapshot.schema_version, 1);
ok(Number.isFinite(Date.parse(snapshot.generated_at)), 'Snapshot needs a generation timestamp.');
deepStrictEqual(snapshot.queries, queries, 'Rebuild snapshot after a query change.');

const sources = new Set(['public_dataset', 'synthetic', 'synthetic_fixture', 'real_beta', 'catalog_metadata']);
const units = new Set(['listens', 'accounts', 'plays', 'percent', 'ms', 'tracks', 'percentage_points', 'percentage_points_per_second']);
for (const [key, number] of Object.entries(snapshot.numbers)) {
  ok(Object.hasOwn(queries, number.query_id), `${key} needs a registered query.`);
  ok(sources.has(number.data_origin), `${key} needs a valid source.`);
  ok(units.has(number.unit), `${key} needs a valid unit.`);
  equal(number.generated_at, snapshot.generated_at, `${key} timestamp mismatch.`);
  ok(number.filter && Object.keys(number.filter).length > 0, `${key} needs a filter.`);
  ok(Object.values(number.filter).every((value) => value === null || ['string', 'number', 'boolean'].includes(typeof value)),
    `${key} can contain only scalar filter information.`);
  ok(number.n === null || Number.isSafeInteger(number.n) && number.n >= 0, `${key} has an invalid N.`);
  if (number.status === 'measured') {
    ok(number.value !== null && Number.isFinite(number.value), `${key} has an invalid value.`);
    if (!key.startsWith('synthetic_effect_')) ok(number.value >= 0, `${key} has a negative count or absolute measurement.`);
    ok(number.n !== null, `${key} needs a measured denominator or count.`);
    if (number.unit === 'percent') ok(number.value <= 100, `${key} is outside the percent range.`);
  } else {
    ok(number.status === 'no_data' || number.status === 'withheld', `${key} has an invalid status.`);
    equal(number.value, null, `${key} must omit values while ${number.status}.`);
  }
  if (number.data_origin === 'real_beta') equal(number.status, 'withheld', 'Use a separately reviewed publication for beta metrics.');
}

const report = readFileSync(reportPath, 'utf8');
const notebook = readFileSync(notebookPath, 'utf8');
const unsupportedClaim = /GDPR[-\s]+compliant|100\s*%\s*minh\s+bạch|minh\s+bạch\s*100\s*%|nguyên\s+nhân\s+gốc|\bproving\b/iu;
const documents = ['README.md', ...globSync('docs/**/*.md').sort(), notebookPath];
for (const path of documents) {
  const body = path === reportPath ? report : path === notebookPath ? notebook : readFileSync(path, 'utf8');
  const normalized = body.normalize('NFC');
  const claim = unsupportedClaim.exec(normalized);
  if (claim) {
    const line = normalized.slice(0, claim.index).split('\n').length;
    throw new Error(`Unsupported claim at ${path}:${line}: ${claim[0]}`);
  }
}
// Regenerating the report verifies every numeral, unit, source heading and reference.
equal(report.replace(/\r\n/g, '\n'), renderReport(snapshot), 'Report drift. Run npm run reports:build.');

function normalizeNotebookForAudit(raw: string) {
  const nb = JSON.parse(raw);
  for (const cell of nb.cells) {
    if (cell.outputs) {
      for (const output of cell.outputs) {
        if (output.data && typeof output.data['image/png'] === 'string') {
          ok(output.data['image/png'].startsWith('iVBORw0KGgo'), 'Image output must be a valid PNG base64 string');
          output.data['image/png'] = '[VALID_PNG_OUTPUT]';
        }
      }
    }
  }
  return nb;
}

deepStrictEqual(normalizeNotebookForAudit(notebook), normalizeNotebookForAudit(createNotebook(snapshotBytes)),
  'Notebook output is stale. Run npm run reports:notebook.');
console.log(`Verified ${Object.keys(snapshot.numbers).length} metric records, executed notebook output, and wording in ${documents.length} documents.`);
