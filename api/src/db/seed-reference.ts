// npm run db:seed:reference. Task T3 replaces this with loading data/reference/.
if (process.env.NODE_ENV === 'production') {
  console.error('Refused: reference data is never loaded in production.');
} else {
  console.error(
    'NOT BUILT YET: loading the reference data. Task T3 builds it. Nothing was loaded.',
  );
}
process.exitCode = 1;
