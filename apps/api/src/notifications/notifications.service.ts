import { Injectable } from '@nestjs/common';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma.service';

export interface RoleNotificationPayload {
  type:
    | 'ORDER_CREATED'
    | 'ORDER_READY'
    | 'WAITER_NOTE'
    | 'STATUS_UPDATE'
    | 'STOCK_ALERT'
    | 'TRANSFER_ALERT'
    | 'BEU_ORDER'
    | 'CHEF_STOCK_REQUEST'
    | 'WASTAGE_REQUEST'
    | 'COOKING_WASTE'
    | 'MONEY_OUT';
  title: string;
  message: string;
  url?: string;
  targetRoles: string[];
  orderNumber?: string;
  tableNumber?: string;
  excludeUserId?: string;
  dedupKey?: string;
}

@Injectable()
export class NotificationsService {
  private vapidReady = false;
  private cachedPublicKey: string | null = null;
  private webpushModule: any = null;

  constructor(private readonly prisma: PrismaService) {}

  private async getWebPush(): Promise<any> {
    if (this.webpushModule) return this.webpushModule;
    // Use native dynamic import so TypeScript CommonJS compilation does not rewrite to require()
    const mod = await (Function('return import("web-push")')() as Promise<any>);
    this.webpushModule = mod?.default || mod;
    return this.webpushModule;
  }

  private normalizeRole(role?: string | null): string {
    const r = String(role || '').toUpperCase();
    if (r === 'MAIN_STOREKEEPER') return 'MANAGER';
    if (r === 'KITCHEN_STOREKEEPER') return 'HEAD_CHEF';
    return r;
  }

  private async ensureVapidKeys(): Promise<{ publicKey: string; privateKey: string }> {
    const webpush = await this.getWebPush();
    const envPub = process.env.VAPID_PUBLIC_KEY;
    const envPriv = process.env.VAPID_PRIVATE_KEY;
    if (envPub && envPriv) {
      if (!this.vapidReady) {
        webpush.setVapidDetails('mailto:alerts@5gchicken.local', envPub, envPriv);
        this.vapidReady = true;
        this.cachedPublicKey = envPub;
      }
      return { publicKey: envPub, privateKey: envPriv };
    }

    const existing = await this.prisma.auditLog.findFirst({
      where: { entityName: 'SYSTEM_CONFIG', entityId: 'VAPID_KEYS' },
      orderBy: { createdAt: 'desc' },
    });
    const stored = (existing?.newValue as { publicKey?: string; privateKey?: string }) || {};
    if (stored.publicKey && stored.privateKey) {
      if (!this.vapidReady) {
        webpush.setVapidDetails('mailto:alerts@5gchicken.local', stored.publicKey, stored.privateKey);
        this.vapidReady = true;
        this.cachedPublicKey = stored.publicKey;
      }
      return { publicKey: stored.publicKey, privateKey: stored.privateKey };
    }

    const generated = webpush.generateVAPIDKeys();
    const actor = await this.prisma.user.findFirst({ where: { isActive: true }, select: { id: true } });
    if (actor) {
      await this.prisma.auditLog.create({
        data: {
          userId: actor.id,
          action: 'VAPID_GENERATED',
          entityName: 'SYSTEM_CONFIG',
          entityId: 'VAPID_KEYS',
          reason: 'Auto-generated Web Push VAPID keys',
          newValue: { publicKey: generated.publicKey, privateKey: generated.privateKey },
        },
      }).catch(() => {});
    }
    webpush.setVapidDetails('mailto:alerts@5gchicken.local', generated.publicKey, generated.privateKey);
    this.vapidReady = true;
    this.cachedPublicKey = generated.publicKey;
    return generated;
  }

  async getVapidPublicKey(): Promise<{ publicKey: string }> {
    if (this.cachedPublicKey) return { publicKey: this.cachedPublicKey };
    const { publicKey } = await this.ensureVapidKeys();
    return { publicKey };
  }

  private hashEndpoint(endpoint: string): string {
    return crypto.createHash('sha256').update(endpoint).digest('hex').slice(0, 32);
  }

  async saveSubscription(userId: string, role: string, subscription: any) {
    if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
      return { ok: false };
    }
    const actor = userId
      ? await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } })
      : null;
    const resolvedUserId =
      actor?.id || (await this.prisma.user.findFirst({ where: { isActive: true }, select: { id: true } }))?.id;
    if (!resolvedUserId) return { ok: false };

    const endpointHash = this.hashEndpoint(subscription.endpoint);
    const normalizedRole = this.normalizeRole(actor?.role || role);

    await this.prisma.auditLog.deleteMany({
      where: { entityName: 'PUSH_SUBSCRIPTION', entityId: endpointHash },
    }).catch(() => {});

    await this.prisma.auditLog.create({
      data: {
        userId: resolvedUserId,
        action: 'PUSH_SUBSCRIBED',
        entityName: 'PUSH_SUBSCRIPTION',
        entityId: endpointHash,
        reason: `Web Push enabled for ${normalizedRole}`,
        newValue: {
          userId: resolvedUserId,
          role: normalizedRole,
          subscription,
        },
      },
    });

    return { ok: true, role: normalizedRole };
  }

  async removeSubscription(endpoint: string) {
    if (!endpoint) return { ok: true };
    const endpointHash = this.hashEndpoint(endpoint);
    await this.prisma.auditLog.deleteMany({
      where: { entityName: 'PUSH_SUBSCRIPTION', entityId: endpointHash },
    }).catch(() => {});
    return { ok: true };
  }

  async notifyRoles(payload: RoleNotificationPayload) {
    try {
      const normalizedTargets = Array.from(
        new Set((payload.targetRoles || []).map((r) => this.normalizeRole(r))),
      );
      if (normalizedTargets.length === 0) return;

      const actor =
        (payload.excludeUserId
          ? await this.prisma.user.findUnique({ where: { id: payload.excludeUserId }, select: { id: true } })
          : null) ||
        (await this.prisma.user.findFirst({ where: { isActive: true }, select: { id: true } }));

      if (actor) {
        await this.prisma.auditLog.create({
          data: {
            userId: actor.id,
            action: payload.type,
            entityName: 'APP_NOTIFICATION',
            entityId: payload.dedupKey || `${payload.type}-${Date.now()}`,
            reason: payload.title,
            newValue: {
              type: payload.type,
              title: payload.title,
              message: payload.message,
              url: payload.url || '/',
              targetRoles: normalizedTargets,
              orderNumber: payload.orderNumber,
              tableNumber: payload.tableNumber,
              dedupKey: payload.dedupKey,
            },
          },
        }).catch(() => {});
      }

      const webpush = await this.getWebPush();
      await this.ensureVapidKeys();
      const subs = await this.prisma.auditLog.findMany({
        where: { entityName: 'PUSH_SUBSCRIPTION' },
        orderBy: { createdAt: 'desc' },
      });

      const pushBody = JSON.stringify({
        title: payload.title,
        body: payload.message,
        url: payload.url || '/',
        type: payload.type,
        tag: payload.dedupKey || `${payload.type}-${payload.orderNumber || Date.now()}`,
      });

      const staleIds: string[] = [];
      await Promise.all(
        subs.map(async (row) => {
          const val = (row.newValue as any) || {};
          const subRole = this.normalizeRole(val.role);
          if (!normalizedTargets.includes(subRole)) return;
          if (!val.subscription?.endpoint) return;
          try {
            await webpush.sendNotification(val.subscription, pushBody, { TTL: 300 });
          } catch (err: any) {
            if (err?.statusCode === 404 || err?.statusCode === 410) {
              staleIds.push(row.id);
            }
          }
        }),
      );

      if (staleIds.length > 0) {
        await this.prisma.auditLog.deleteMany({
          where: { id: { in: staleIds } },
        }).catch(() => {});
      }
    } catch {
      // Never block core order/inventory operations on notification dispatch
    }
  }

  async getNotificationsForRole(role: string, _userId?: string, since?: number) {
    const normalizedRole = this.normalizeRole(role);
    const where: any = { entityName: 'APP_NOTIFICATION' };
    if (since && Number.isFinite(since) && since > 0) {
      where.createdAt = { gt: new Date(since) };
    }

    const logs = await this.prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 60,
    });

    return logs
      .filter((l) => {
        const val = (l.newValue as any) || {};
        const targets: string[] = Array.isArray(val.targetRoles) ? val.targetRoles : [];
        return targets.includes(normalizedRole);
      })
      .slice(0, 40)
      .map((l) => {
        const val = (l.newValue as any) || {};
        return {
          id: l.id,
          dedupKey: val.dedupKey || l.entityId,
          type: val.type || l.action,
          title: val.title || l.reason || 'Notification',
          message: val.message || '',
          url: val.url || '/',
          orderNumber: val.orderNumber,
          tableNumber: val.tableNumber,
          timestamp: l.createdAt.getTime(),
        };
      });
  }
}
