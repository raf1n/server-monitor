import { Entity, PrimaryColumn, Column, CreateDateColumn, UpdateDateColumn } from 'typeorm';

@Entity('servers')
export class ServerEntity {
  @PrimaryColumn()
  id!: string;

  @Column()
  name!: string;

  /** Chosen in the dashboard, and shown instead of the name that the agent sends. */
  @Column({ type: 'varchar', nullable: true })
  label?: string | null;

  /** Reports of a disabled server are dropped, and it raises no alerts. */
  @Column({ default: false })
  disabled!: boolean;

  @Column()
  host!: string;

  @Column({ default: 'dynamic' })
  region!: string;

  @Column({ default: 'online' })
  status!: string;

  @Column({ type: 'int', nullable: true })
  intervalMs?: number;

  @Column({ nullable: true })
  agentVersion?: string;

  @Column({ type: 'timestamptz', nullable: true })
  lastSeen!: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
