import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { probe } from './probe';

let server: Server;
let base: string;

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/moved') res.writeHead(302, { Location: '/' });
    else res.statusCode = req.url === '/broken' ? 503 : 200;
    res.end('hello');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

it('accepts a page that works, also after a redirect', async () => {
  expect(await probe(`${base}/`)).toMatchObject({ error: null, certExpiresAt: null });
  expect((await probe(`${base}/moved`)).error).toBeNull();
});

it('explains what is wrong', async () => {
  expect((await probe(`${base}/broken`)).error).toBe('it answered with error 503');
  expect((await probe('http://127.0.0.1:1/')).error).toMatch(/refused|bad port/);
});
