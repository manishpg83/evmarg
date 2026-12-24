import { getResponse } from 'msw/utils/get-response';
import type { RequestHandler } from 'msw';
import { isScenario, type Scenario } from './scenarios.ts';
import { handlers } from './server.ts';

/** One request the page made to the API. */
export interface SeenRequest {
  method: string;
  /** Without /api/v1, such as "/searches" */
  path: string;
  body: unknown;
}

/** The body as sent. One that is not JSON stays text, and the mock API refuses it. */
function readBody(text: string): unknown {
  try {
    return text ? JSON.parse(text) : undefined;
  } catch {
    return text;
  }
}

const active = new Set<Scenario>();
const standard = handlers((scenario) => active.has(scenario));
let first: RequestHandler[] = [];
let realFetch: typeof fetch | undefined;

/**
 * The mock API. It takes the place of fetch() inside the page, for the browser and for tests alike,
 * so no service worker has to be published with the site.
 */
export const mockApi = {
  /** Every request to the API since start(), oldest first. */
  requests: [] as SeenRequest[],

  start(...scenarios: Scenario[]): void {
    this.stop();
    this.play(...scenarios);
    const original = globalThis.fetch;
    realFetch = original;
    globalThis.fetch = async (input, init) => {
      const address = input instanceof Request ? input.url : String(input);
      const { pathname } = new URL(address, location.href);
      if (!pathname.startsWith('/api/v1/')) return original(input, init);
      const request =
        input instanceof Request ? input : new Request(new URL(address, location.href), init);
      const text = await request.clone().text();
      this.requests.push({
        method: request.method,
        path: pathname.replace('/api/v1', ''),
        body: readBody(text),
      });
      const { signal } = request;
      const stopped = new Promise<never>((_, reject) => {
        const stop = (): void => reject(signal.reason as Error);
        if (signal.aborted) stop();
        else signal.addEventListener('abort', stop, { once: true });
      });
      const response = await Promise.race([getResponse([...first, ...standard], request), stopped]);
      if (!response || response.type === 'error') throw new TypeError('no-answer');
      return response;
    };
  },

  /** Changes what the API pretends, from now on. Without scenarios everything is normal. */
  play(...scenarios: Scenario[]): void {
    active.clear();
    for (const scenario of scenarios.filter(isScenario)) active.add(scenario);
  },

  /** Answers of your own, tried before the others: mockApi.use(http.get('*\/api/v1/site', ...)). */
  use(...own: RequestHandler[]): void {
    first = [...own, ...first];
  },

  stop(): void {
    if (realFetch) globalThis.fetch = realFetch;
    realFetch = undefined;
    first = [];
    active.clear();
    this.requests.length = 0;
  },
};
