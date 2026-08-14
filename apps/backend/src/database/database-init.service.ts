import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { UserEntity } from './entities/user.entity';

@Injectable()
export class DatabaseInitService implements OnModuleInit {
  private readonly logger = new Logger(DatabaseInitService.name);

  private get userRepo() {
    return this.dataSource.getRepository(UserEntity);
  }

  constructor(
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
  ) {}

  async onModuleInit() {
    try {
      await this.setupHypertables();
    } catch (err) {
      this.logger.warn(`Hypertable setup skipped: ${(err as Error).message}`);
    }
    try {
      await this.seedAdminUser();
    } catch (err) {
      this.logger.warn(`Admin user seeding skipped: ${(err as Error).message}`);
    }
  }

  private async ensureInitialized() {
    if (!this.dataSource.isInitialized) {
      await this.dataSource.initialize();
    }
  }

  private async setupHypertables() {
    await this.ensureInitialized();

    const retentionDays =
      Number(this.configService.get<string>('METRICS_RETENTION_DAYS', '7')) || 7;

    const hypertables = [{ table: 'metric_snapshots', column: 'timestamp' }];

    for (const { table, column } of hypertables) {
      // Use the stable public view for the idempotency check. create_hypertable
      // with migrate_data => TRUE throws if the table is already a hypertable,
      // so only call it when the table is NOT one yet.
      const rows = await this.dataSource.query(
        'SELECT 1 FROM timescaledb_information.hypertables WHERE hypertable_name = $1',
        [table],
      );

      if (rows.length === 0) {
        this.logger.log(`Converting ${table} to hypertable...`);
        await this.dataSource.query(
          'SELECT create_hypertable($1, $2, if_not_exists => TRUE, migrate_data => TRUE)',
          [table, column],
        );
      } else {
        this.logger.log(`${table} is already a hypertable`);
      }

      // Compression: TimescaleDB 2.28+ requires columnstore to be enabled
      // before add_compression_policy works. Try the classic API first, then
      // the columnstore path, and degrade gracefully on older/newer versions
      // rather than failing boot (retention still applies).
      try {
        await this.dataSource.query(
          "SELECT add_compression_policy($1, INTERVAL '1 day', if_not_exists => TRUE)",
          [table],
        );
      } catch {
        try {
          await this.dataSource.query(
            'CALL convert_to_columnstore($1, if_not_columnstore => TRUE)',
            [table],
          );
          await this.dataSource.query(
            "CALL add_columnstore_policy($1, INTERVAL '1 day', if_not_exists => TRUE)",
            [table],
          );
        } catch (err) {
          this.logger.warn(`Compression setup skipped for ${table}: ${(err as Error).message}`);
        }
      }

      await this.dataSource.query(
        'SELECT add_retention_policy($1, make_interval(days => $2), if_not_exists => TRUE)',
        [table, retentionDays],
      );
    }

    this.logger.log(`TimescaleDB hypertables configured with ${retentionDays}-day retention`);
  }

  private async seedAdminUser() {
    const count = await this.userRepo.count();
    if (count === 0) {
      const username = this.configService.get<string>('ADMIN_USERNAME', 'admin');
      const password = this.configService.get<string>('ADMIN_PASSWORD');
      if (!password) {
        this.logger.error('ADMIN_PASSWORD environment variable is required when no users exist.');
        throw new Error('ADMIN_PASSWORD is required');
      }
      const hash = await bcrypt.hash(password, 10);
      await this.userRepo.save({ username, password: hash, role: 'admin' });
      this.logger.log(`Default admin user created: ${username}`);
    } else {
      const adminCount = await this.userRepo.count({
        where: { role: 'admin' as any },
      });
      if (adminCount === 0) {
        const firstUser = await this.userRepo.findOne({
          where: {},
          order: { createdAt: 'ASC' } as any,
        });
        if (firstUser) {
          firstUser.role = 'admin' as any;
          await this.userRepo.save(firstUser);
          this.logger.log(`Promoted existing user to admin: ${firstUser.username}`);
        }
      }
    }
  }
}
