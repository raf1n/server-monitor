import { Body, Controller, Get, Module, Post } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { isAllowedOrigin, setupRequestChecks } from './request-origin';

const DASHBOARD = 'https://pc.example.ts.net';

@Controller()
class EchoController {
  @Get()
  read() {
    return 'read';
  }

  @Post()
  write(@Body() body: unknown) {
    return { body: body ?? null };
  }
}

@Module({ controllers: [EchoController] })
class EchoModule {}

describe('isAllowedOrigin', () => {
  const host = 'pc.example.ts.net';

  it('allows the dashboard, its own address, and clients that are not browsers', () => {
    expect(isAllowedOrigin({ origin: DASHBOARD, host: 'backend:3300' }, DASHBOARD)).toBe(true);
    expect(
      isAllowedOrigin({ origin: 'http://localhost:8081', host: 'localhost:8081' }, DASHBOARD),
    ).toBe(true);
    expect(isAllowedOrigin({ host }, DASHBOARD)).toBe(true);
  });

  it.each([`${DASHBOARD}:8443`, 'https://other.example.ts.net', 'https://evil.example', 'null'])(
    'refuses %s',
    (origin) => expect(isAllowedOrigin({ origin, host }, DASHBOARD)).toBe(false),
  );
});

describe('setupRequestChecks', () => {
  let app: NestExpressApplication;
  let url: string;

  beforeAll(async () => {
    app = await NestFactory.create<NestExpressApplication>(EchoModule, {
      bodyParser: false,
      logger: false,
    });
    setupRequestChecks(app, DASHBOARD);
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
  });
  afterAll(() => app.close());

  const post = (contentType: string, body: string, origin?: string) =>
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': contentType, ...(origin && { Origin: origin }) },
      body,
    });

  it('accepts JSON from the dashboard and from agents', async () => {
    for (const origin of [DASHBOARD, undefined]) {
      const res = await post('application/json', '{"a":1}', origin);
      expect(await res.json()).toEqual({ body: { a: 1 } });
    }
  });

  it('refuses changes from another site, but not reads', async () => {
    const other = `${DASHBOARD}:8443`;
    expect((await post('application/json', '{"a":1}', other)).status).toBe(403);
    expect((await fetch(url, { headers: { Origin: other } })).status).toBe(200);
  });

  it('does not read web forms', async () => {
    const res = await post('application/x-www-form-urlencoded', 'a=1');
    expect(await res.json()).toEqual({ body: null });
  });
});
