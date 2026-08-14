import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Baseline schema migration.
 *
 * Captures the schema that the 7 TypeORM entities previously produced via
 * `synchronize`. Hand-authored, idempotent (IF NOT EXISTS everywhere) so it is
 * safe to run both on a fresh DB and on a DB that synchronize already created.
 *
 * Column naming follows TypeORM's default = the camelCase property name
 * (e.g. "serverId", "createdAt"), hence the double-quoted identifiers.
 */
export class Baseline1752000000000 implements MigrationInterface {
  name = 'Baseline1752000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── users ──────────────────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "users" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "username" character varying NOT NULL,
        "password" character varying NOT NULL,
        "role" character varying NOT NULL DEFAULT 'viewer',
        "email" character varying,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_fe0bb3f6520ee277950f1cbf3c4" UNIQUE ("username")
      )
    `);

    // ── servers ────────────────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "servers" (
        "id" character varying NOT NULL,
        "name" character varying NOT NULL,
        "host" character varying NOT NULL,
        "region" character varying NOT NULL DEFAULT 'dynamic',
        "status" character varying NOT NULL DEFAULT 'online',
        "intervalMs" integer,
        "agentVersion" character varying,
        "lastSeen" TIMESTAMP WITH TIME ZONE,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_46fca6a4c63a1d2f4e1b8a8a8a8" PRIMARY KEY ("id")
      )
    `);

    // ── api_keys ───────────────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "api_keys" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "keyHash" character varying NOT NULL,
        "keyPrefix" character varying NOT NULL,
        "serverId" character varying,
        "label" character varying,
        "revoked" boolean NOT NULL DEFAULT false,
        "lastUsedAt" TIMESTAMP WITH TIME ZONE,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_6b4f0f8e0c1a2b3c4d5e6f7a8b9" PRIMARY KEY ("id")
      )
    `);

    // ── settings ───────────────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "settings" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "key" character varying NOT NULL,
        "value" text NOT NULL,
        "serverId" character varying,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_9a7f0f8e0c1a2b3c4d5e6f7a8b9" PRIMARY KEY ("id")
      )
    `);

    // ── alerts ─────────────────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "alerts" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "serverId" character varying NOT NULL,
        "title" character varying NOT NULL,
        "message" text NOT NULL,
        "severity" character varying NOT NULL,
        "source" character varying NOT NULL DEFAULT 'agent',
        "sourceId" character varying,
        "acknowledged" boolean NOT NULL DEFAULT false,
        "timestamp" TIMESTAMP WITH TIME ZONE NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_0a7f0f8e0c1a2b3c4d5e6f7a8b9" PRIMARY KEY ("id")
      )
    `);

    // ── notifications ──────────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "notifications" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "serverId" character varying,
        "type" character varying NOT NULL,
        "title" character varying NOT NULL,
        "message" text NOT NULL,
        "severity" character varying NOT NULL,
        "status" character varying NOT NULL DEFAULT 'pending',
        "destination" character varying,
        "meta" jsonb,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_1a7f0f8e0c1a2b3c4d5e6f7a8b9" PRIMARY KEY ("id")
      )
    `);

    // ── metric_snapshots ───────────────────────────────────────────────────
    // Composite PK (id, timestamp): TimescaleDB requires every unique index to
    // include the partitioning column (timestamp) for hypertables.
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "metric_snapshots" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "serverId" character varying NOT NULL,
        "cpu" double precision NOT NULL,
        "memory" double precision NOT NULL,
        "memoryUsed" double precision NOT NULL,
        "memoryTotal" double precision NOT NULL,
        "disk" double precision NOT NULL,
        "diskUsed" double precision NOT NULL,
        "diskTotal" double precision NOT NULL,
        "networkIn" double precision NOT NULL,
        "networkOut" double precision NOT NULL,
        "activeProcesses" integer NOT NULL,
        "loadAvg" jsonb,
        "uptime" integer NOT NULL,
        "mounts" jsonb,
        "processes" jsonb,
        "history" jsonb,
        "alerts" jsonb,
        "containers" jsonb,
        "ports" jsonb,
        "raw" jsonb,
        "timestamp" TIMESTAMP WITH TIME ZONE NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_2a7f0f8e0c1a2b3c4d5e6f7a8b9" PRIMARY KEY ("id", "timestamp")
      )
    `);

    // ── Indexes (idempotent) ───────────────────────────────────────────────

    // Backfill columns that were added to the entity after the original
    // synchronize schema (a DB that already had metric_snapshots won't get
    // them from CREATE TABLE IF NOT EXISTS).
    await queryRunner.query(`
      ALTER TABLE "metric_snapshots"
        ADD COLUMN IF NOT EXISTS "containers" jsonb,
        ADD COLUMN IF NOT EXISTS "ports" jsonb
    `);

    // api_keys.serverId
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS "IDX_apikeys_serverId" ON "api_keys" ("serverId")',
    );
    // settings (key, serverId) unique — the entity declares a unique composite
    await queryRunner.query(
      'CREATE UNIQUE INDEX IF NOT EXISTS "IDX_settings_key_serverId" ON "settings" ("key", "serverId")',
    );
    // alerts.serverId
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS "IDX_alerts_serverId" ON "alerts" ("serverId")',
    );
    // alerts.sourceId
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS "IDX_alerts_sourceId" ON "alerts" ("sourceId")',
    );
    // alerts (serverId, timestamp)
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS "IDX_alerts_server_timestamp" ON "alerts" ("serverId", "timestamp")',
    );
    // notifications.serverId
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS "IDX_notifications_serverId" ON "notifications" ("serverId")',
    );
    // notifications (serverId, createdAt)
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS "IDX_notifications_server_createdAt" ON "notifications" ("serverId", "createdAt")',
    );
    // metric_snapshots.serverId
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS "IDX_metrics_serverId" ON "metric_snapshots" ("serverId")',
    );
    // metric_snapshots.timestamp
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS "IDX_metrics_timestamp" ON "metric_snapshots" ("timestamp")',
    );

    // ── Dedupe + unique (timestamp, serverId) — Phase 2.1's schema change ──
    // Safe on a DB that synchronize already populated with duplicates.
    // timestamp FIRST: TimescaleDB requires any unique index to include the
    // partitioning column as the leading column for hypertables.
    await queryRunner.query(`
      DELETE FROM "metric_snapshots" a USING "metric_snapshots" b
      WHERE a."serverId" = b."serverId"
        AND a."timestamp" = b."timestamp"
        AND a.id < b.id
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_metrics_server_timestamp"
      ON "metric_snapshots" ("timestamp", "serverId")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "metric_snapshots"');
    await queryRunner.query('DROP TABLE IF EXISTS "notifications"');
    await queryRunner.query('DROP TABLE IF EXISTS "alerts"');
    await queryRunner.query('DROP TABLE IF EXISTS "settings"');
    await queryRunner.query('DROP TABLE IF EXISTS "api_keys"');
    await queryRunner.query('DROP TABLE IF EXISTS "servers"');
    await queryRunner.query('DROP TABLE IF EXISTS "users"');
  }
}
