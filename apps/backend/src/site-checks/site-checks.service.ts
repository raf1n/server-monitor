import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AlertsService } from '../alerts/alerts.service';
import { formatDuration } from '../common/format-duration';
import { SiteCheckEntity } from '../database/entities/site-check.entity';
import { probe, ProbeResult } from './probe';

const CHECK_INTERVAL_MS = 60_000;
/** One failed check can be a hiccup. */
const FAILURES_BEFORE_ALERT = 2;
const DAY_MS = 86_400_000;
const CERT_WARNING_DAYS = 14;
const CERT_CRITICAL_DAYS = 3;

/** Checks that websites answer and that their certificates are not about to expire. */
@Injectable()
export class SiteChecksService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SiteChecksService.name);
  private timer?: ReturnType<typeof setInterval>;
  private checking = false;

  constructor(
    @InjectRepository(SiteCheckEntity) private readonly repo: Repository<SiteCheckEntity>,
    private readonly alerts: AlertsService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.checkAll(), CHECK_INTERVAL_MS);
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  list(): Promise<SiteCheckEntity[]> {
    return this.repo.find({ order: { url: 'ASC' } });
  }

  async add(address: string): Promise<SiteCheckEntity> {
    const url = new URL(address).href;
    if (await this.repo.findOneBy({ url })) {
      throw new ConflictException('This website is already on the list');
    }
    const site = await this.repo.save(this.repo.create({ url }));
    await this.record(site, await probe(url));
    return await this.repo.findOneByOrFail({ id: site.id });
  }

  async remove(id: string): Promise<void> {
    const { affected } = await this.repo.delete(id);
    if (!affected) throw new NotFoundException();
  }

  async checkAll(): Promise<void> {
    if (this.checking) return;
    this.checking = true;
    try {
      const sites = await this.repo.find();
      await Promise.all(
        sites.map(async (site) => {
          try {
            await this.record(site, await probe(site.url));
          } catch (err) {
            // Nothing was saved, so the next check raises the alert again.
            this.logger.warn(`Check of ${site.url} was not saved: ${(err as Error).message}`);
          }
        }),
      );
    } catch (err) {
      this.logger.warn(`Website checks skipped: ${(err as Error).message}`);
    } finally {
      this.checking = false;
    }
  }

  /** Saves a result, and raises an alert when it changes something worth knowing. */
  async record(site: SiteCheckEntity, result: ProbeResult, now = new Date()): Promise<void> {
    const { host } = new URL(site.url);
    const alert = { serverId: host, source: 'site.monitor' };

    const failures = result.error ? site.failures + 1 : 0;
    let { status, downSince } = site;
    if (!result.error) {
      if (status === 'down') {
        await this.alerts.raise({
          ...alert,
          severity: 'info',
          title: `${host} is back`,
          message: `${site.url} works again after ${formatDuration(now.getTime() - (downSince ?? now).getTime())}.`,
        });
      }
      status = 'up';
      downSince = null;
    } else {
      downSince ??= now;
      if (status !== 'down' && failures >= FAILURES_BEFORE_ALERT) {
        await this.alerts.raise({
          ...alert,
          severity: 'critical',
          title: `${host} is down`,
          message: `${site.url} does not work: ${result.error}.`,
        });
        status = 'down';
      }
    }

    // Keep the known date when the certificate could not be read this time.
    const certExpiresAt = result.certExpiresAt ?? site.certExpiresAt;
    let { certAlert } = site;
    if (result.certExpiresAt) {
      const days = Math.floor((result.certExpiresAt.getTime() - now.getTime()) / DAY_MS);
      const level =
        days <= CERT_CRITICAL_DAYS ? 'critical' : days <= CERT_WARNING_DAYS ? 'warning' : null;
      if (level && level !== certAlert) {
        const date = result.certExpiresAt.toISOString().slice(0, 10);
        await this.alerts.raise({
          ...alert,
          severity: level,
          title:
            days < 0
              ? `SSL certificate of ${host} has expired`
              : `SSL certificate of ${host} expires ${days === 0 ? 'today' : `in ${days} day${days === 1 ? '' : 's'}`}`,
          message: `The certificate of ${host} is valid until ${date}. Check that its automatic renewal works.`,
        });
      }
      certAlert = level;
    }

    await this.repo.update(site.id, {
      status,
      failures,
      downSince,
      certExpiresAt,
      certAlert,
      error: result.error,
      responseMs: result.error ? null : result.responseMs,
      checkedAt: now,
    });
  }
}
