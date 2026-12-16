import { Guild, GuildMember, PermissionFlagsBits } from 'discord.js';
import { StateStore } from './stateStore';

export interface VerificationRecord {
  guildId: string;
  userId: string;
  verifiedAt: number;
  verifiedBy: string;
  method: 'MANUAL' | 'AUTO_TRUST';
}

export interface GuildGatekeeperConfig {
  enabled: boolean;
  verifiedRoleId?: string;
  minAccountAgeHours: number;
  requireAvatar: boolean;
}

export class VerificationGatekeeper {
  private readonly records = new Map<string, VerificationRecord>();
  private readonly configs = new Map<string, GuildGatekeeperConfig>();
  private readonly stateStore?: StateStore;

  constructor(stateStore?: StateStore) {
    this.stateStore = stateStore;
    if (this.stateStore) {
      const saved = this.stateStore.load();
      for (const [guildId, data] of Object.entries(saved.guilds)) {
        const extra = data as unknown as {
          verifications?: VerificationRecord[];
          gatekeeperConfig?: GuildGatekeeperConfig;
        };
        if (Array.isArray(extra.verifications)) {
          for (const rec of extra.verifications) {
            this.records.set(`${guildId}:${rec.userId}`, rec);
          }
        }
        if (extra.gatekeeperConfig) {
          this.configs.set(guildId, extra.gatekeeperConfig);
        }
      }
    }
  }

  private persistGuild(guildId: string): void {
    if (!this.stateStore) return;
    const current = this.stateStore.load();
    const existing = current.guilds[guildId];
    if (!existing) return;

    const list = Array.from(this.records.values()).filter((r) => r.guildId === guildId);
    current.guilds[guildId] = {
      ...existing,
      verifications: list,
      gatekeeperConfig: this.getConfig(guildId),
    } as typeof existing & {
      verifications: VerificationRecord[];
      gatekeeperConfig: GuildGatekeeperConfig;
    };

    this.stateStore.save(current);
  }

  public getConfig(guildId: string): GuildGatekeeperConfig {
    let cfg = this.configs.get(guildId);
    if (!cfg) {
      cfg = {
        enabled: false,
        minAccountAgeHours: 24,
        requireAvatar: false,
      };
      this.configs.set(guildId, cfg);
    }
    return cfg;
  }

  public setConfig(guildId: string, patch: Partial<GuildGatekeeperConfig>): GuildGatekeeperConfig {
    const updated = {
      ...this.getConfig(guildId),
      ...patch,
    };
    this.configs.set(guildId, updated);
    this.persistGuild(guildId);
    return updated;
  }

  public isVerified(guildId: string, userId: string): boolean {
    return this.records.has(`${guildId}:${userId}`);
  }

  public async verifyMember(
    guild: Guild,
    userId: string,
    verifiedBy: string,
    method: 'MANUAL' | 'AUTO_TRUST' = 'MANUAL'
  ): Promise<boolean> {
    const cfg = this.getConfig(guild.id);
    const member = await guild.members.fetch(userId).catch(() => null);
    const botMember = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));

    if (
      member &&
      botMember &&
      cfg.verifiedRoleId &&
      botMember.permissions.has(PermissionFlagsBits.ManageRoles)
    ) {
      const role = guild.roles.cache.get(cfg.verifiedRoleId);
      if (role && role.position < botMember.roles.highest.position) {
        await member.roles
          .add(role, `[Hyperion Guard] Verificación (${method})`)
          .catch(() => null);
      }
    }

    const record: VerificationRecord = {
      guildId: guild.id,
      userId,
      verifiedAt: Date.now(),
      verifiedBy,
      method,
    };

    this.records.set(`${guild.id}:${userId}`, record);
    this.persistGuild(guild.id);
    return true;
  }

  public async revokeVerification(guild: Guild, userId: string): Promise<boolean> {
    const cfg = this.getConfig(guild.id);
    const member = await guild.members.fetch(userId).catch(() => null);
    const botMember = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));

    if (
      member &&
      botMember &&
      cfg.verifiedRoleId &&
      botMember.permissions.has(PermissionFlagsBits.ManageRoles)
    ) {
      const role = guild.roles.cache.get(cfg.verifiedRoleId);
      if (role && role.position < botMember.roles.highest.position && member.roles.cache.has(role.id)) {
        await member.roles
          .remove(role, '[Hyperion Guard] Verificación revocada')
          .catch(() => null);
      }
    }

    const deleted = this.records.delete(`${guild.id}:${userId}`);
    this.persistGuild(guild.id);
    return deleted;
  }

  public evaluateEligibility(member: GuildMember): { ok: boolean; reasons: string[] } {
    const cfg = this.getConfig(member.guild.id);
    if (!cfg.enabled) {
      return { ok: true, reasons: [] };
    }

    const reasons: string[] = [];
    const ageHours = Math.max(0, (Date.now() - member.user.createdTimestamp) / 3600000);

    if (ageHours < cfg.minAccountAgeHours) {
      reasons.push(
        `Antigüedad de cuenta insuficiente (${Math.floor(ageHours)}h < ${cfg.minAccountAgeHours}h requeridas)`
      );
    }

    if (cfg.requireAvatar && member.user.avatar === null) {
      reasons.push('Se requiere avatar personalizado para verificar');
    }

    return {
      ok: reasons.length === 0,
      reasons,
    };
  }
}