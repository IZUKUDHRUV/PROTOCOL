import { handleCallback } from '@vercel/queue';
import { handleQueueMessage } from '../../server/api/vercelApi.mjs';

/** Runs saved jobs. Vercel Queues calls this in private and calls it again if it fails. */
export const POST = handleCallback(handleQueueMessage);
