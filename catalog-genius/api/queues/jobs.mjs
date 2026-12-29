import { handleCallback } from '@vercel/queue';
import { createVercelApi } from '../../server/api/vercelApi.mjs';

/** Runs one saved job. Vercel Queues calls this in private and calls it again if it fails. */
export const POST = handleCallback(async (message) => {
  await createVercelApi().runJob(message);
});
