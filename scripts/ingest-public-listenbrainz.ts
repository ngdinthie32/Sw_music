import {execFileSync} from 'node:child_process';
import {publicDatasetId, publicSamplePath} from './prepare-listenbrainz-public';

const env = {
  ...process.env,
  LB_DATA_ORIGIN: 'public_dataset'
};
execFileSync(process.execPath,
  ['--env-file-if-exists=.env', '--import', 'tsx', 'scripts/etl-listenbrainz.ts', publicSamplePath, publicDatasetId],
  {stdio: 'inherit', env});
