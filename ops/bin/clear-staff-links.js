// Requirements, section 7: who made or reviewed something is kept for 24 months. Run by daily.sh as
// evmarg_command, from the release that is live. Prints how many links were cleared.
import { clearOldStaffLinks } from '../../api/dist/db/changes.js';
import { createPool, inTransaction } from '../../api/dist/db/pool.js';
import { dateInIndia } from '../../api/dist/domain/dates.js';

const pool = createPool(process.env.DATABASE_URL);
try {
  console.log(await inTransaction(pool, (client) => clearOldStaffLinks(client, dateInIndia())));
} finally {
  await pool.end();
}
