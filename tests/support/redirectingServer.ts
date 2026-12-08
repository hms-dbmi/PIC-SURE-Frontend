import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * A loopback server whose `url` answers 307 to `/followed`, which answers `followedBody` and
 * records each request it gets. Tests use it to check that a credentialed fetch is not followed.
 */
export async function redirectingServer({ followedBody = {} }: { followedBody?: unknown } = {}) {
  const followed: { authorization?: string }[] = [];
  const server = createServer((request, response) => {
    if (request.url === '/followed') {
      followed.push({ authorization: request.headers.authorization });
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(followedBody));
      return;
    }
    response.writeHead(307, { Location: '/followed' });
    response.end();
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/start`,
    followed,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
