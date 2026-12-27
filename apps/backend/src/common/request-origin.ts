import type { IncomingHttpHeaders } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';

/**
 * Browsers send the login cookie to every port of the dashboard's host name, and count its
 * sibling names as the same site. So the cookie alone does not prove who is asking.
 * Agents and scripts send no Origin.
 */
export function isAllowedOrigin(headers: IncomingHttpHeaders, dashboard: string): boolean {
  const { origin, host } = headers;
  if (!origin || origin === dashboard) return true;
  // The dashboard opened under another address, such as http://localhost:8081.
  return origin === `https://${host}` || origin === `http://${host}`;
}

/** Create the app with `bodyParser: false`, because the default also reads web forms. */
export function setupRequestChecks(app: NestExpressApplication, dashboard: string): void {
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (
      ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ||
      isAllowedOrigin(req.headers, dashboard)
    ) {
      next();
      return;
    }
    res.status(403).json({ statusCode: 403, message: 'Requests from other sites are not allowed' });
  });
  // Reports from servers with many containers and PM2 apps are larger than the 100 KB default.
  app.useBodyParser('json', { limit: '1mb' });
}
