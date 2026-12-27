import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy } from 'passport-jwt';
import { Request } from 'express';
import { SessionsService, SessionUser, TokenPayload } from './sessions.service';

export function extractJwtFromRequest(req: Request): string | null {
  // Priority 1: httpOnly cookie (primary auth mechanism)
  if (req.cookies?.token) {
    return req.cookies.token;
  }
  // Priority 2: Authorization header (backward compat for API consumers)
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.slice(7);
  }
  return null;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private readonly sessions: SessionsService,
    configService: ConfigService,
  ) {
    const jwtSecret = configService.get<string>('JWT_SECRET');
    if (!jwtSecret) {
      throw new Error('JWT_SECRET environment variable is required');
    }
    super({
      jwtFromRequest: extractJwtFromRequest,
      ignoreExpiration: false,
      secretOrKey: jwtSecret,
      algorithms: ['HS256'],
    });
  }

  async validate(payload: TokenPayload): Promise<SessionUser> {
    const user = await this.sessions.find(payload);
    if (!user) throw new UnauthorizedException('Session has ended');
    return user;
  }
}
