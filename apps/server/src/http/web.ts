// The built frontend, from a folder: the desktop app opens it from here, so the page and the API share one
// address and the guard treats the page's calls as its own. It's read as files, never imported: the server
// doesn't depend on the frontend's code.
//
// These routes sit behind the guard like the API's, so a page is refused to another website or a wrong `Host`
// just as a call is. Nothing here is secret: the app's token arrives on the link the server prints, not in a file.
import { statSync } from 'node:fs';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance, FastifyReply } from 'fastify';

/** Vite's build names these by their contents, so a browser may keep them for good. */
const HASHED = /^assets\//;
const YEAR = 365 * 24 * 60 * 60 * 1000;

export async function registerWeb(app: FastifyInstance, folder: string): Promise<void> {
  // `serve: false`: only the route below sends files, so the rules for what it sends are in one place.
  await app.register(fastifyStatic, { root: folder, serve: false });

  app.get('/*', (request, reply) => {
    const file = (request.params as { '*': string })['*'];
    // The API's own addresses that aren't an operation keep the API's 404, not a page. So do hidden files and
    // `..`, which a built frontend never has.
    if (file === 'api' || file.startsWith('api/') || isHidden(file)) return notFound(reply);
    if (isFileIn(folder, file)) {
      reply.header('x-content-type-options', 'nosniff');
      return HASHED.test(file)
        ? reply.sendFile(file, { maxAge: YEAR, immutable: true })
        : reply.header('cache-control', 'no-cache').sendFile(file, { cacheControl: false });
    }
    // Anything else is one of the app's own addresses, such as /t/12 or an artifact at /t/12/a/plan.md, which the
    // page routes itself. But a missing script or image is a 404: answering it with the page would hand a script
    // tag HTML. Only a page load asks for HTML.
    const wantsPage = (request.headers.accept ?? '').includes('text/html');
    if (path.extname(file) !== '' && !wantsPage) return notFound(reply);
    return reply
      .header('x-content-type-options', 'nosniff')
      .header('cache-control', 'no-cache')
      .sendFile('index.html', { cacheControl: false });
  });
}

function notFound(reply: FastifyReply): FastifyReply {
  reply.callNotFound();
  return reply;
}

// The folder is our own build output, trusted like the server's code: a symlink in it is followed.
const isHidden = (file: string) => file.split(/[/\\]/).some((part) => part.startsWith('.'));

/** Whether `file` is a file in `folder`, not a folder and not outside it. */
function isFileIn(folder: string, file: string): boolean {
  if (file === '') return false;
  const full = path.resolve(folder, file);
  if (!full.startsWith(folder + path.sep)) return false;
  try {
    return statSync(full).isFile();
  } catch {
    return false;
  }
}
