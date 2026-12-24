/**
 * What the mock API can pretend. In "npm run dev:mocks", add them to an address, separated by
 * commas: http://localhost:5173/?mock=two-states,no-email. They last until the tab is closed.
 * "?mock=" goes back to normal. In tests: openPage('/states', { mock: ['two-states'] }).
 */
export const scenarios = [
  // Data
  'unchecked', // shows T4 of the outside source F1, as in the tables of requirements section 11
  'two-states', // adds Test State 2 (AC-104)
  'nothing-covered', // no covered area yet
  'long-list', // 45 more stations in Test City, some without a network
  'no-email', // the contact email is not supplied (AC-118)
  'no-map', // the map is switched off (FC-6)
  // Failures
  'offline', // no connection (FC-5)
  'server-error', // every request fails with 500
  'limit', // searches and place searches are refused (FC-12)
  'places-down', // place search is unavailable (FC-7)
  'never-answers', // stays loading
  // Where "Use my location" finds the driver, in the browser only. Normally in Test City
  'location-refused',
  'location-not-found',
  'location-highway', // in Test Highway, partly covered (O1)
  'location-outside', // in no area, stations within 50 km (O2)
  'location-uncovered', // in Test Town (O4)
  'location-other-state', // in no covered state (O5)
] as const;
export type Scenario = (typeof scenarios)[number];

export const isScenario = (name: string): name is Scenario =>
  (scenarios as readonly string[]).includes(name);
