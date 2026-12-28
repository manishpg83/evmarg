import { once } from 'node:events';
import type { ServerResponse } from 'node:http';
import type { FastifyInstance } from 'fastify';

/**
 * The end of each step, in milliseconds after the signal to stop. All of it must fit in 5 s, also on
 * a busy server. A request may use the time until its queries end, and most need far less.
 */
export const stopTimes = {
  /**
   * Queries of requests that still run are given up, so that the driver gets a 503. The totals may
   * then need a new connection to the database, which takes a moment on a busy server.
   */
  queries: 3_000,
  /** What is still open is cut off: a slow reader, or a connection that never sent a request. */
  connections: 3_500,
  /** Totals that are not saved by now are reported as lost. */
  totals: 4_000,
  /** server.ts ends the process, whatever still runs. */
  process: 4_200,
};

/**
 * Makes app.close() end in time. Without this, a connection that nginx keeps open holds the API for
 * 72 s after its last answer, because Node closes only those that are idle at the start.
 */
export function endInTime(
  app: FastifyInstance,
  steps: { endQueries: () => void; finishTotals: (limitMs: number) => Promise<void> },
): void {
  const open = new Set<ServerResponse>();
  const timers: NodeJS.Timeout[] = [];
  let started: number | undefined;

  /** Closes the connection after this answer. Earlier answers on it must then leave it open. */
  const closeAfter = (response: ServerResponse): void => {
    for (const other of open) {
      if (other.req.socket === response.req.socket && !other.headersSent) {
        other.removeHeader('Connection');
      }
    }
    if (!response.headersSent) response.setHeader('Connection', 'close');
  };
  // Before Fastify's own listener, which answers some requests at once.
  app.server.prependListener('request', (_request, response: ServerResponse) => {
    if (started !== undefined) closeAfter(response);
    open.add(response);
    response.once('close', () => open.delete(response));
  });

  app.addHook('preClose', async () => {
    started = performance.now();
    open.forEach(closeAfter);
    timers.push(
      setTimeout(steps.endQueries, stopTimes.queries),
      setTimeout(() => app.server.closeAllConnections(), stopTimes.connections),
    );
    // Node takes a connection for idle once its answer has ended, and would cut off what has not
    // been sent yet. That can be much when the driver has a slow connection.
    for (;;) {
      const sending = [...open].filter((one) => one.writableEnded && !one.writableFinished);
      if (sending.length === 0) return;
      await Promise.all(sending.map((response) => once(response, 'close')));
    }
  });

  // Fastify runs this after the last connection has closed.
  app.addHook('onClose', async () => {
    timers.forEach(clearTimeout);
    const used = started === undefined ? 0 : performance.now() - started;
    await steps.finishTotals(Math.max(0, stopTimes.totals - used));
  });
}
