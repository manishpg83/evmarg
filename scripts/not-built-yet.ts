// Stands in for a command that a later task builds. It always fails, so it can never look like a pass.
const [task = 'a later task', what = 'This command'] = process.argv.slice(2);
console.error(`NOT BUILT YET: ${what}. Task ${task} builds it. Nothing was checked.`);
process.exit(1);
