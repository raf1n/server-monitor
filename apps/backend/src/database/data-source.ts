import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { ServerEntity } from './entities/server.entity';
import { MetricSnapshotEntity } from './entities/metric-snapshot.entity';
import { AlertEntity } from './entities/alert.entity';
import { NotificationEntity } from './entities/notification.entity';
import { SettingsEntity } from './entities/settings.entity';
import { UserEntity } from './entities/user.entity';
import { ApiKeyEntity } from './entities/api-key.entity';
import { SiteCheckEntity } from './entities/site-check.entity';

/**
 * Standalone DataSource for the TypeORM CLI (migration:generate/run/revert).
 * Mirrors the runtime connection config in database.module.ts.
 */
export const AppDataSource = new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 5432),
  username: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || 'postgres',
  database: process.env.DB_NAME || 'server_monitor',
  entities: [
    ServerEntity,
    MetricSnapshotEntity,
    AlertEntity,
    NotificationEntity,
    SettingsEntity,
    UserEntity,
    ApiKeyEntity,
    SiteCheckEntity,
  ],
  migrations: [__dirname + '/migrations/*.ts'],
  migrationsTableName: 'typeorm_migrations',
  synchronize: false,
  logging: false,
});
