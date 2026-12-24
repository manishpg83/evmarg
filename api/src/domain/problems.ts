/** Something a driver asked for does not exist or is not public. The code is the one in the contract. */
export class NotFound extends Error {
  readonly code: 'state_not_found' | 'area_not_found' | 'place_not_found' | 'station_not_listed';

  constructor(code: NotFound['code']) {
    super(code);
    this.code = code;
  }
}

/** A maintainer's change does not fit the data we hold. The message is for the maintainer. */
export class DataProblem extends Error {}
