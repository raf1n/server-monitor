import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type Redis from 'ioredis';
import { Repository } from 'typeorm';
import { UserEntity, UserRole } from '../database/entities/user.entity';
import { REDIS_PUBLISHER } from '../redis/redis.module';

export const SESSION_SECONDS = 24 * 60 * 60;

/** What the login token contains. `jti` is the ID of the session. */
export interface TokenPayload {
  sub: string;
  jti?: string;
}

export interface SessionUser {
  userId: string;
  username: string;
  role: UserRole;
  sessionId: string;
}

/**
 * A login token stays valid until it expires, so on its own it cannot be taken back.
 * Redis therefore keeps the open sessions of each user, and a token only counts while its
 * session is in that list.
 */
@Injectable()
export class SessionsService {
  constructor(
    @Inject(REDIS_PUBLISHER) private readonly redis: Redis,
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
  ) {}

  async open(userId: string, sessionId: string): Promise<void> {
    await this.redis
      .multi()
      .sadd(this.key(userId), sessionId)
      .expire(this.key(userId), SESSION_SECONDS)
      .exec();
  }

  /** The user of a verified token, or null when the session has ended. */
  async find({ sub, jti }: TokenPayload): Promise<SessionUser | null> {
    if (!jti || !(await this.redis.sismember(this.key(sub), jti))) return null;
    const user = await this.users.findOne({
      where: { id: sub },
      select: ['id', 'username', 'role'],
    });
    return user && { userId: user.id, username: user.username, role: user.role, sessionId: jti };
  }

  async end(userId: string, sessionId: string): Promise<void> {
    await this.redis.srem(this.key(userId), sessionId);
  }

  async endOthers(userId: string, sessionId: string): Promise<void> {
    await this.redis.del(this.key(userId));
    await this.open(userId, sessionId);
  }

  private key(userId: string): string {
    return `sessions:${userId}`;
  }
}
