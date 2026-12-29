import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Each test process gets its own local state file, so runs do not see each other's orders.
process.env.CATALOG_STATE_FILE = path.join(os.tmpdir(), `catalog-genius-test-${process.pid}.json`);
process.on('exit', () => fs.rmSync(process.env.CATALOG_STATE_FILE, { force: true }));
process.env.STEEL_MAX_PER_MINUTE = '1000'; // The limit is tested on its own.
