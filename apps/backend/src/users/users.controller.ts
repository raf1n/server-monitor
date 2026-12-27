import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Req,
  Logger,
  HttpCode,
  HttpStatus,
  ForbiddenException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Public } from '../auth/public.decorator';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { SessionsService, SessionUser } from '../auth/sessions.service';
import { StatsGateway } from '../websocket/stats.gateway';
import { UsersService } from './users.service';
import { RegisterUserDto, UpdateProfileDto } from '../dtos/users.dto';

@Controller('users')
export class UsersController {
  private readonly logger = new Logger(UsersController.name);

  constructor(
    private readonly users: UsersService,
    private readonly configService: ConfigService,
    private readonly sessions: SessionsService,
    private readonly gateway: StatsGateway,
  ) {}

  @Public()
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  async register(@Body() body: RegisterUserDto) {
    const allowRegistration = this.configService.get<string>('ALLOW_REGISTRATION') === 'true';
    if (!allowRegistration) {
      throw new ForbiddenException(
        'Registration is disabled. Ask an admin to create your account.',
      );
    }
    const user = await this.users.create({ ...body, role: 'viewer' });

    return user;
  }

  @Post('create')
  @Roles('admin')
  @UseGuards(RolesGuard)
  @HttpCode(HttpStatus.CREATED)
  async createUser(@Req() req: any, @Body() body: RegisterUserDto) {
    const user = await this.users.create({ ...body, role: 'viewer' });

    this.logger.log(`Admin ${req.user.username} created user: ${user.username}`);
    return user;
  }

  @Get('me')
  async getProfile(@Req() req: any) {
    const user = await this.users.findByIdOrUsername(req.user?.userId);
    if (!user) return { id: null };
    return user;
  }

  @Patch('me')
  async updateProfile(@Req() req: { user: SessionUser }, @Body() body: UpdateProfileDto) {
    const { userId, sessionId } = req.user;
    const user = await this.users.updateProfile(userId, body);
    if (body.newPassword) {
      await this.sessions.endOthers(userId, sessionId);
      this.gateway.closeOtherSessions(userId, sessionId);
    }
    return user;
  }
}
