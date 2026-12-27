import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
} from '@nestjs/websockets';
import { Inject, OnModuleInit, Logger, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Server, Socket } from 'socket.io';
import * as jwt from 'jsonwebtoken';
import { REDIS_SUBSCRIBER } from '../redis/redis.module';
import { WsThrottle, WsThrottlerGuard } from './ws-throttler.guard';
import type Redis from 'ioredis';
import { SessionsService, TokenPayload } from '../auth/sessions.service';
import { isAllowedOrigin } from '../common/request-origin';

@WebSocketGateway({
  transports: ['websocket'],
})
export class StatsGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnModuleInit, OnGatewayInit
{
  private readonly logger = new Logger(StatsGateway.name);

  @WebSocketServer()
  server!: Server;

  constructor(
    @Inject(REDIS_SUBSCRIBER) private readonly redisSub: Redis,
    private readonly configService: ConfigService,
    private readonly sessions: SessionsService,
  ) {}

  afterInit(server: Server) {
    const cors = {
      origin: this.configService.get<string>('CORS_ORIGIN', 'http://localhost:5173'),
      credentials: true,
    };
    (server as any).opts = { ...(server as any).opts, cors };
    if ((server as any).engine?.opts) {
      (server as any).engine.opts.cors = cors;
    }

    server.use((client, next) => {
      this.authorize(client).then(
        () => next(),
        (e: Error) => {
          this.logger.warn(`Connection refused: ${e.message}`);
          next(new Error('Unauthorized'));
        },
      );
    });
  }

  private setupRedisSubscription() {
    this.redisSub.psubscribe('stats:*', (err) => {
      if (err) {
        this.logger.error('Redis psubscribe error:', err);
        return;
      }
      this.logger.log('Subscribed to stats:* on Redis');
    });
  }

  onModuleInit() {
    this.setupRedisSubscription();

    this.redisSub.on(
      'pmessage',
      (_pattern: string, channel: string, message: string) => {
        const serverId = channel.replace('stats:', '');
        try {
          const stats = JSON.parse(message);
          this.server
            .to(`server:${serverId}`)
            .emit('stats', { serverId, ...stats });
        } catch {
          this.logger.error(
            'Failed to parse stats message:',
            message.slice(0, 100),
          );
        }
      },
    );

    this.redisSub.on('reconnect', () => {
      this.logger.warn('Redis subscriber reconnected — re-subscribing to stats:*');
      this.setupRedisSubscription();
    });

    this.redisSub.on('error', (err) => {
      this.logger.error(`Redis subscriber error: ${err.message}`);
    });

    this.redisSub.on('end', () => {
      this.logger.warn('Redis subscriber connection ended');
    });
  }

  emitAlert(
    serverId: string,
    alert: {
      id: string;
      title: string;
      message: string;
      severity: string;
      timestamp: Date;
      source: string;
      acknowledged: boolean;
    },
  ) {
    this.server.to(`server:${serverId}`).emit('alert', { ...alert, serverId });
  }

  /** Runs before a connection is accepted, so nobody can subscribe without a session. */
  async authorize(client: Socket): Promise<void> {
    const { headers } = client.handshake;
    const dashboard = this.configService.get<string>('CORS_ORIGIN', 'http://localhost:5173');
    if (!isAllowedOrigin(headers, dashboard)) throw new Error('opened by another site');

    const cookie = headers.cookie?.match(/(?:^|;\s*)token=([^;]*)/);
    if (!cookie) throw new Error('no token');

    const secret = this.configService.getOrThrow<string>('JWT_SECRET');
    const payload = jwt.verify(decodeURIComponent(cookie[1]), secret, { algorithms: ['HS256'] });
    const user = await this.sessions.find(payload as TokenPayload);
    if (!user) throw new Error('session has ended');

    client.data.user = user;
    await client.join([`session:${user.sessionId}`, `user:${user.userId}`]);
  }

  closeSession(sessionId: string): void {
    this.server.in(`session:${sessionId}`).disconnectSockets(true);
  }

  closeOtherSessions(userId: string, sessionId: string): void {
    this.server.in(`user:${userId}`).except(`session:${sessionId}`).disconnectSockets(true);
  }

  handleConnection(client: Socket) {
    this.logger.log(`Client connected: ${client.id}`);
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`Client disconnected: ${client.id}`);
  }

  @SubscribeMessage('subscribe')
  @UseGuards(WsThrottlerGuard)
  @WsThrottle({ limit: 30, windowMs: 60_000 })
  handleSubscribe(client: Socket, payload: { serverId: string }) {
    const { serverId } = payload;
    if (!serverId) return;
    if (client.data.user?.role !== 'admin') {
      this.logger.warn(
        `${client.id} (${client.data.user?.role}) tried to subscribe to ${serverId} — denied`,
      );
      return;
    }

    client.join(`server:${serverId}`);
    this.logger.log(`${client.id} subscribed to ${serverId}`);
  }

  @SubscribeMessage('unsubscribe')
  handleUnsubscribe(client: Socket, payload: { serverId: string }) {
    const { serverId } = payload;
    client.leave(`server:${serverId}`);
  }
}
