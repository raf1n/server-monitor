import { MigrationInterface, QueryRunner } from 'typeorm';

const RENAMES = [
  ['notificationEmail', 'notification.email'],
  ['notificationWebhook', 'notification.webhook'],
  ['notificationDiscord', 'notification.discord'],
  ['notificationTelegramBotToken', 'notification.telegram.bot_token'],
  ['notificationTelegramChatId', 'notification.telegram.chat_id'],
];

/** The Settings page used to save channels under names the notifier never read. */
export class RenameNotificationSettings1766620800000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [from, to] of RENAMES) {
      await queryRunner.query(
        `UPDATE "settings" s SET "key" = $2
          WHERE s."key" = $1
            AND NOT EXISTS (
              SELECT 1 FROM "settings" n
               WHERE n."key" = $2 AND n."serverId" IS NOT DISTINCT FROM s."serverId"
            )`,
        [from, to],
      );
      await queryRunner.query('DELETE FROM "settings" WHERE "key" = $1', [from]);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const [from, to] of RENAMES) {
      await queryRunner.query('UPDATE "settings" SET "key" = $1 WHERE "key" = $2', [from, to]);
    }
  }
}
