import { Injectable, UnauthorizedException, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';
import { UsersService } from '../users/users.service';
import { SessionsService, TokenPayload } from './sessions.service';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly usersService: UsersService,
    private readonly sessions: SessionsService,
  ) {}

  async login(username: string, password: string): Promise<{ accessToken: string }> {
    const user = await this.usersService.findByUsername(username);
    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const payload: TokenPayload = { sub: user.id, jti: randomUUID() };
    await this.sessions.open(user.id, payload.jti!);
    return {
      accessToken: this.jwtService.sign(payload),
    };
  }

  /** Ends the session of a token. Returns its ID, or null when the token is not valid. */
  async logout(token: string): Promise<string | null> {
    let payload: TokenPayload;
    try {
      payload = this.jwtService.verify<TokenPayload>(token, { algorithms: ['HS256'] });
    } catch {
      return null;
    }
    if (!payload.jti) return null;
    await this.sessions.end(payload.sub, payload.jti);
    return payload.jti;
  }
}
