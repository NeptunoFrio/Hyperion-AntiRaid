import { Client, Guild } from 'discord.js';
import { RiskEngine } from './riskEngine';
import { PolicyEngine } from './policyEngine';
import { ResponseEngine } from './responseEngine';
import { AuditEngine } from './auditEngine';
import { ThreatCategory, ThreatSignal } from './types';

export interface TrustEntry {
  id: string;
  type: 'USER' | 'ROLE' | 'BOT' | 'WEBHOOK' | 'CHANNEL';
  expiresAt?: number;
  addedBy: string;
}

export interface GuildSecurityConfig {
  guildId: string;
  enabledModules: Record<ThreatCategory, boolean>;
  strictMode: boolean;
  trustList: TrustEntry[];
}

export class SecurityCore {
  public readonly riskEngine: RiskEngine;
  public readonly policyEngine: PolicyEngine;
  public readonly auditEngine: AuditEngine;
  public readonly responseEngine: ResponseEngine;

  private readonly guildConfigs = new Map<string, GuildSecurityConfig>();

  constructor(private readonly client: Client) {
    this.riskEngine = new RiskEngine();
    this.policyEngine = new PolicyEngine();
    this.auditEngine = new AuditEngine();
    this.responseEngine = new ResponseEngine(this.riskEngine, this.auditEngine);
  }

  public getGuildConfig(guildId: string): GuildSecurityConfig {
    let cfg = this.guildConfigs.get(guildId);
    if (!cfg) {
      cfg = {
        guildId,
        strictMode: false,
        trustList: [],
        enabledModules: {
          ANTI_RAID: true,
          ANTI_NUKE: true,
          ANTI_SPAM: true,
          ANTI_PHISHING: true,
          ANTI_IMPERSONATION: true,
          PERMISSIONS: true,
          ACCOUNT_GUARD: true,
          WEBHOOK_GUARD: true,
          INVITE_GUARD: true,
          CHANNEL_GUARD: true,
          ROLE_GUARD: true,
          MEMBER_GUARD: true,
          MULTIMEDIA_GUARD: true,
        },
      };
      this.guildConfigs.set(guildId, cfg);
    }
    return cfg;
  }

  public isModuleActive(guildId: string, category: ThreatCategory): boolean {
    return this.getGuildConfig(guildId).enabledModules[category] ?? true;
  }

  public toggleModule(guildId: string, category: ThreatCategory): boolean {
    const cfg = this.getGuildConfig(guildId);
    cfg.enabledModules[category] = !cfg.enabledModules[category];
    return cfg.enabledModules[category];
  }

  public addTrustEntry(guildId: string, entry: TrustEntry): void {
    const cfg = this.getGuildConfig(guildId);
    cfg.trustList = cfg.trustList.filter(
      (item) => !(item.id === entry.id && item.type === entry.type)
    );
    cfg.trustList.push(entry);
  }

  public removeTrustEntry(guildId: string, id: string): boolean {
    const cfg = this.getGuildConfig(guildId);
    const before = cfg.trustList.length;
    cfg.trustList = cfg.trustList.filter((item) => item.id !== id);
    return cfg.trustList.length < before;
  }

  public isTrusted(guild: Guild, actorId?: string, roleIds: string[] = []): boolean {
    if (!actorId) return false;
    if (actorId === guild.ownerId || actorId === this.client.user?.id) return true;

    const now = Date.now();
    const cfg = this.getGuildConfig(guild.id);
    cfg.trustList = cfg.trustList.filter((t) => !t.expiresAt || t.expiresAt > now);

    return cfg.trustList.some(
      (t) =>
        (t.type === 'USER' && t.id === actorId) ||
        (t.type === 'BOT' && t.id === actorId) ||
        (t.type === 'ROLE' && roleIds.includes(t.id))
    );
  }

  public async emitSignal(signal: ThreatSignal): Promise<void> {
    try {
      if (!this.isModuleActive(signal.guildId, signal.category)) return;

      const guild =
        this.client.guilds.cache.get(signal.guildId) ??
        (await this.client.guilds.fetch(signal.guildId).catch(() => null));

      if (!guild) return;

      let actorRoleIds: string[] = [];
      if (signal.actorId) {
        const member = await guild.members.fetch(signal.actorId).catch(() => null);
        if (member) {
          actorRoleIds = Array.from(member.roles.cache.keys());
        }
      }

      const isProtectedActor = this.isTrusted(guild, signal.actorId, actorRoleIds);
      const assessment = this.riskEngine.ingest(signal);
      const cfg = this.getGuildConfig(guild.id);

      const decision = this.policyEngine.evaluate(assessment, {
        isProtectedActor,
        strictMode: cfg.strictMode,
      });

      await this.responseEngine.execute(guild, assessment, decision);
    } catch (err) {
      console.error('[SecurityCore] Error aislado en procesamiento de señal:', err);
    }
  }
}