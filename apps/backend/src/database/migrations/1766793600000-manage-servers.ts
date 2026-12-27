import { MigrationInterface, QueryRunner } from 'typeorm';

export class ManageServers1766793600000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "servers"
        ADD COLUMN IF NOT EXISTS "label" character varying,
        ADD COLUMN IF NOT EXISTS "disabled" boolean NOT NULL DEFAULT false
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "servers" DROP COLUMN IF EXISTS "label", DROP COLUMN IF EXISTS "disabled"',
    );
  }
}
