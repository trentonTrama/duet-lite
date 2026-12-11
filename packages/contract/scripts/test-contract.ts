// `npm run contract:test`: runs the Postman collection against a fresh mock, or against BASE_URL.
import { requireCli, runCollection, startMock, updateMock } from './postman.ts';

requireCli();
const { BASE_URL } = process.env;
if (BASE_URL) process.exit(await runCollection(BASE_URL));

updateMock();
const port = 4510; // not 4010, so it can run while `npm run mock` does
const mock = await startMock(port, false);
const status = await runCollection(`http://localhost:${port}`);
mock.stop();
process.exit(status);
