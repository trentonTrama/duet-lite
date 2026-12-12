// Sits in front of Postman's mock and turns nested requests into flat ones: see mock-spec.ts.
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { nestedRoutes } from './mock-spec.ts';

async function readBody(request: IncomingMessage): Promise<string> {
  let text = '';
  for await (const chunk of request.setEncoding('utf8')) text += chunk as string;
  return text;
}

export async function startNesting(port: number, mockUrl: string): Promise<Server> {
  const routes = nestedRoutes().map((route) => ({
    ...route,
    pattern: new RegExp(`^${route.path.replace(/\{\w+\}/, '(\\d+)')}$`),
  }));

  const answer = async (request: IncomingMessage, body: string): Promise<Response> => {
    const url = new URL(request.url ?? '/', mockUrl);
    const headers = new Headers();
    for (const [name, value] of Object.entries(request.headers))
      if (typeof value === 'string' && !['host', 'connection', 'content-length'].includes(name))
        headers.set(name, value);
    const method = request.method ?? 'GET';
    const send = (path: string, text: string) =>
      fetch(`${mockUrl}${path}`, { method, headers, ...(text && { body: text }) });

    for (const route of routes) {
      const id = Number(route.pattern.exec(url.pathname)?.[1]);
      if (route.method !== method || !id) continue;
      if (method === 'POST') {
        const sent: unknown = body ? JSON.parse(body) : {};
        headers.set('content-type', 'application/json');
        return send(
          route.flatPath,
          JSON.stringify({ ...(sent as object), [route.fields[0] ?? '']: id }),
        );
      }
      const response = await send(route.flatPath + url.search, '');
      if (response.status !== 200) return response;
      const items = (await response.json()) as Record<string, unknown>[];
      return Response.json(items.filter((item) => route.fields.some((f) => item[f] === id)));
    }
    return send(url.pathname + url.search, body);
  };

  // Postman's stateful mock seeds a list on its first use, and requests that arrive together then
  // fail or lose rows for good (a page fetching two lists at once loses a seeded meeting). So it
  // gets one request at a time.
  let queue = Promise.resolve();
  const server = createServer((request, response) => {
    const turn = queue.then(async () => {
      try {
        const reply = await answer(request, await readBody(request));
        const type = reply.headers.get('content-type');
        const content = Buffer.from(await reply.arrayBuffer());
        response.writeHead(reply.status, type ? { 'Content-Type': type } : {});
        response.end(content);
      } catch (error: unknown) {
        response.writeHead(error instanceof SyntaxError ? 400 : 502);
        response.end(`The mock failed: ${String(error)}\n`);
      }
    });
    queue = turn.catch(() => undefined);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return server;
}
