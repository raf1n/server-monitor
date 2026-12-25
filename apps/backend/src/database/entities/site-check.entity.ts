import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('site_checks')
export class SiteCheckEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', unique: true })
  url!: string;

  @Column({ type: 'varchar', default: 'pending' })
  status!: 'pending' | 'up' | 'down';

  /** Failed checks in a row. */
  @Column({ type: 'int', default: 0 })
  failures!: number;

  @Column({ type: 'varchar', nullable: true })
  error!: string | null;

  @Column({ type: 'int', nullable: true })
  responseMs!: number | null;

  @Column({ type: 'timestamptz', nullable: true })
  checkedAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  downSince!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  certExpiresAt!: Date | null;

  /** The certificate alert already sent, so that each is sent once. */
  @Column({ type: 'varchar', nullable: true })
  certAlert!: 'warning' | 'critical' | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
