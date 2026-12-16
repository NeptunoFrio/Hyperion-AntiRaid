import {
  Guild,
  GuildMember,
  PermissionFlagsBits,
  Role,
} from 'discord.js';
import { StateStore } from './stateStore';

export interface QuarantineRecord {
  guildId: string;
  userId: string;
  roleIds: string[];
  quarantineRoleId: string;
  reason: string;
  quarantinedAt: number;
}

export class QuarantineEngine {
  private readonly records = new Map<string, QuarantineRecord>();
  private readonly stateStore?: StateStore;

  constructor(stateStore?: StateStore) {
    this.stateStore = stateStore;
    if (this.stateStore) {
      const saved = this.stateStore.load();
      for (const [guildId, data] of Object.entries(saved.guilds)) {
        const extra = (data as unknown as { quarantines?: QuarantineRecord[] }).quarantines;
        if (Array.isArray(extra)) {
          for (const rec of extra) {
            this.records.set(`${guildId}:${rec.userId}`, rec);
          }
        }
      }
    }
  }

  private persistGuildQuarantines(guildId: string): void {
    if (!this.stateStore) return;
    const current = this.stateStore.load();
    const existing = current.guilds[guildId];
    if (!existing) return;

    const list = Array.from(this.records.values()).filter((r) => r.guildId === guildId);
    current.guilds[guildId] = {
      ...existing,
      quarantines: list,
    } as typeof existing & { quarantines: QuarantineRecord[] };

    this.stateStore.save(current);
  }

  public getRecord(guildId: string, userId: string): QuarantineRecord | undefined {
    return this.records.get(`${guildId}:${userId}`);
  }

  public listGuildQuarantines(guildId: string): QuarantineRecord[] {
    return Array.from(this.records.values()).filter((r) => r.guildId === guildId);
  }

  private async ensureQuarantineRole(
    guild: Guild,
    botMember: GuildMember
  ): Promise<Role | null> {
    let role = guild.roles.cache.find((r) => r.name === 'Hyperion Quarantine');
    if (!role) {
      role = await guild.roles
        .create({
          name: 'Hyperion Quarantine',
          color: 0x2b2d31,
          permissions: [],
          reason: '[Hyperion Guard] Creación de rol de cuarentena',
        })
        .catch(() => undefined);
    }

    if (!role || role.position >= botMember.roles.highest.position) {
      return null;
    }

    return role;
  }

  public async quarantineMember(
    guild: Guild,
    userId: string,
    reason: string
  ): Promise<QuarantineRecord | null> {
    const botMember = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
    if (!botMember || !botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
      return null;
    }

    const member = await guild.members.fetch(userId).catch(() => null);
    if (!member || member.id === guild.ownerId) {
      return null;
    }

    if (member.roles.highest.position >= botMember.roles.highest.position) {
      return null;
    }

    const qRole = await this.ensureQuarantineRole(guild, botMember);
    if (!qRole) {
      return null;
    }

    const previousRoleIds = member.roles.cache
      .filter((r) => r.id !== guild.id && !r.managed && r.position < botMember.roles.highest.position)
      .map((r) => r.id);

    if (previousRoleIds.length > 0) {
      await member.roles
        .remove(previousRoleIds, `[Hyperion Guard] Cuarentena: ${reason}`)
        .catch(() => null);
    }

    await member.roles
      .add(qRole, `[Hyperion Guard] Cuarentena: ${reason}`)
      .catch(() => null);

    const record: QuarantineRecord = {
      guildId: guild.id,
      userId: member.id,
      roleIds: previousRoleIds,
      quarantineRoleId: qRole.id,
      reason,
      quarantinedAt: Date.now(),
    };

    this.records.set(`${guild.id}:${member.id}`, record);
    this.persistGuildQuarantines(guild.id);
    return record;
  }

  public async releaseMember(guild: Guild, userId: string): Promise<boolean> {
    const botMember = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
    if (!botMember || !botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
      return false;
    }

    const key = `${guild.id}:${userId}`;
    const record = this.records.get(key);
    const member = await guild.members.fetch(userId).catch(() => null);

    if (member) {
      const qRole = record
        ? guild.roles.cache.get(record.quarantineRoleId)
        : guild.roles.cache.find((r) => r.name === 'Hyperion Quarantine');

      if (qRole && member.roles.cache.has(qRole.id)) {
        await member.roles
          .remove(qRole, '[Hyperion Guard] Liberación de cuarentena')
          .catch(() => null);
      }

      if (record && record.roleIds.length > 0) {
        const restorable = record.roleIds.filter((id) => {
          const role = guild.roles.cache.get(id);
          return role && !role.managed && role.position < botMember.roles.highest.position;
        });

        if (restorable.length > 0) {
          await member.roles
            .add(restorable, '[Hyperion Guard] Restauración de roles tras cuarentena')
            .catch(() => null);
        }
      }
    }

    const existed = this.records.delete(key);
    this.persistGuildQuarantines(guild.id);
    return existed || Boolean(member);
  }
}