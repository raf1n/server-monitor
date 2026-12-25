import { MigrationInterface, QueryRunner } from 'typeorm';

export class SiteChecks1766707200000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "site_checks" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4() PRIMARY KEY,
        "url" character varying NOT NULL UNIQUE,
        "status" character varying NOT NULL DEFAULT 'pending',
        "failures" integer NOT NULL DEFAULT 0,
        "error" character varying,
        "responseMs" integer,
        "checkedAt" TIMESTAMP WITH TIME ZONE,
        "downSince" TIMESTAMP WITH TIME ZONE,
        "certExpiresAt" TIMESTAMP WITH TIME ZONE,
        "certAlert" character varying,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "site_checks"');
  }
}
