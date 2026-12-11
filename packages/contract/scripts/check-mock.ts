// Fails if the mock wasn't made from the current spec. Doesn't need the Postman CLI.
import { isMockCurrent } from './postman.ts';

if (!isMockCurrent()) {
  console.error('The Postman mock is out of date. Run `npm run contract`.');
  process.exit(1);
}
