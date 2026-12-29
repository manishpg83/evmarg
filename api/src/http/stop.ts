import type { ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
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
  /** The answers of each open connection that are not finished, in the order of their requests. */
  const open = new Map<Socket, Set<ServerResponse>>();
  /** The answer after which each connection closes. Only set while the API stops. */
  const last = new Map<Socket, ServerResponse>();
  const timers: NodeJS.Timeout[] = [];
  let started: number | undefined;

  /**
   * Closes the connection after this answer. The one before it must then leave it open. There can be
   * thousands on a connection, so this does not go through them.
   */
  const closeAfter = (socket: Socket, response: ServerResponse): void => {
    const before = last.get(socket);
    if (before && !before.headersSent) before.removeHeader('Connection');
    if (!response.headersSent) response.setHeader('Connection', 'close');
    last.set(socket, response);
  };

  const answersOf = (socket: Socket): Set<ServerResponse> => {
    const known = open.get(socket);
    if (known) return known;
    const answers = new Set<ServerResponse>();
    open.set(socket, answers);
    // When the driver goes away, Node 24.11 gives no 'close' for answers that wait behind another.
    socket.once('close', () => {
      open.delete(socket);
      last.delete(socket);
    });
    return answers;
  };

  // Before Fastify's own listener, which answers some requests at once.
  app.server.prependListener('request', ({ socket }, response: ServerResponse) => {
    if (started !== undefined) closeAfter(socket, response);
    const answers = answersOf(socket);
    answers.add(response);
    response.once('close', () => answers.delete(response));
  });

  app.addHook('preClose', async () => {
    started = performance.now();
    // In order, so that only the last answer of each connection closes it.
    for (const [socket, answers] of open) {
      for (const response of answers) closeAfter(socket, response);
    }
    timers.push(
      setTimeout(steps.endQueries, stopTimes.queries),
      setTimeout(() => app.server.closeAllConnections(), stopTimes.connections),
    );
    // Node takes a connection for idle once its answer has ended, and would cut off what has not
    // been sent yet. That can be much when the driver has a slow connection.
    for (;;) {
      const sending: Promise<void>[] = [];
      for (const [socket, answers] of open) {
        // Answers are sent in order, so the last one that is ready stands for those before it.
        const ready = [...answers].findLast((one) => one.writableEnded && !one.writableFinished);
        if (ready) sending.push(gone(socket, ready));
      }
      if (sending.length === 0) return;
      await Promise.all(sending);
    }
  });

  // Fastify runs this after the last connection has closed.
  app.addHook('onClose', async () => {
    timers.forEach(clearTimeout);
    const used = started === undefined ? 0 : performance.now() - started;
    await steps.finishTotals(Math.max(0, stopTimes.totals - used));
  });
}

/**
 * Waits until the answer is sent, or its connection has closed. That also ends the wait when the
 * time for connections is over, because all are then closed.
 */
function gone(socket: Socket, response: ServerResponse): Promise<void> {
  return new Promise((done) => {
    const end = () => {
      socket.off('close', end);
      response.off('close', end);
      done();
    };
    socket.once('close', end);
    response.once('close', end);
  });
}
