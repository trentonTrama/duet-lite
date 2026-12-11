// `npm run mock`: the mock API on 4010 and mock live events on 4011.
import { startEvents } from './mock-events.ts';
import { requireCli, startMock, updateMock } from './postman.ts';

requireCli();
updateMock();
const mock = await startMock(4010, true);
const events = await startEvents(4011).catch((error: unknown) => {
  mock.stop();
  throw error;
});
console.log(
  '\nMock API     http://localhost:4010\nMock events  http://localhost:4011/api/events\n',
);

const stop = () => {
  mock.stop();
  events.close();
  events.closeAllConnections();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
mock.onExit(stop);
