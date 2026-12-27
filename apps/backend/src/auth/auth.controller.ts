import {
  Controller,
  Get,
  Post,
  Body,
  HttpCode,
  HttpStatus,
  Res,
  Req,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { Public } from './public.decorator';
import { AuthService } from './auth.service';
import { LoginDto } from '../dtos/auth.dto';
import { UsersService } from '../users/users.service';
import { StatsGateway } from '../websocket/stats.gateway';
import { extractJwtFromRequest } from './jwt.strategy';
import { SESSION_SECONDS } from './sessions.service';

@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(
    private readonly auth: AuthService,
    private readonly users: UsersService,
    private readonly configService: ConfigService,
    private readonly gateway: StatsGateway,
  ) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body() body: LoginDto, @Res({ passthrough: true }) res: Response) {
    const { accessToken } = await this.auth.login(body.username, body.password);
    const isProd = this.configService.get<string>('NODE_ENV') === 'production';

    res.cookie('token', accessToken, {
      httpOnly: true,
      secure: isProd,
      sameSite: isProd ? 'strict' : 'lax',
      maxAge: SESSION_SECONDS * 1000,
      path: '/',
    });

    return { success: true };
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = extractJwtFromRequest(req);
    const sessionId = token && (await this.auth.logout(token));
    if (sessionId) this.gateway.closeSession(sessionId);
    res.clearCookie('token', { path: '/' });
    return { success: true };
  }

  // Protected by default (global JwtAuthGuard — no @Public() decorator)
  @Get('me')
  async me(@Req() req: Request & { user: { userId: string } }) {
    const user = await this.users.findByIdOrUsername(req?.user?.userId);
    if (!user) return { id: null };

    return user;
  }
}
