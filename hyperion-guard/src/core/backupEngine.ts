import {
  ChannelType,
  Guild,
  OverwriteType,
  PermissionFlagsBits,
} from 'discord.js';

export interface RoleSnapshot {
  id: string;
  name: string;
  color: number;
  hoist: boolean;
  position: number;
  permissions: string;
  mentionable: boolean;
}

export interface OverwriteSnapshot {
  id: string;
  type: OverwriteType;
  allow: string;
  deny: string;
}

export interface ChannelSnapshot {
  id: string;
  name: string;
  type: ChannelType;
  parentId: string | null;
  position: number;
  topic?: string | null;
  nsfw?: boolean;
  rateLimitPerUser?: number;
  overwrites: OverwriteSnapshot[];
}

export interface GuildBackupSnapshot {
  id: string;
  guildId: string;
  createdAt: number;
  createdBy: string;
  roles: RoleSnapshot[];
  channels: ChannelSnapshot[];
}

export interface RestoreReport {
  restoredRoles: number;
  restoredChannels: number;
  restoredPermissions: number;
  skippedItems: string[];
}

export class BackupEngine {
  private readonly backups = new Map<string, GuildBackupSnapshot[]>();
  private readonly maxBackupsPerGuild = 10;

  public async createBackup(guild: Guild, createdBy: string): Promise<GuildBackupSnapshot> {
    const roles: RoleSnapshot[] = guild.roles.cache
      .filter((r) => r.id !== guild.id && !r.managed)
      .sort((a, b) => b.position - a.position)
      .map((r) => ({
        id: r.id,
        name: r.name,
        color: r.color,
        hoist: r.hoist,
        position: r.position,
        permissions: r.permissions.bitfield.toString(),
        mentionable: r.mentionable,
      }));

    const channels: ChannelSnapshot[] = guild.channels.cache
      .filter((c) => !c.isThread())
      .sort((a, b) => {
        const posA = 'rawPosition' in a ? a.rawPosition : 0;
        const posB = 'rawPosition' in b ? b.rawPosition : 0;
        return posA - posB;
      })
      .map((c) => {
        const overwrites: OverwriteSnapshot[] = [];
        if ('permissionOverwrites' in c && c.permissionOverwrites) {
          for (const ow of c.permissionOverwrites.cache.values()) {
            overwrites.push({
              id: ow.id,
              type: ow.type,
              allow: ow.allow.bitfield.toString(),
              deny: ow.deny.bitfield.toString(),
            });
          }
        }

        const rawPos = 'rawPosition' in c ? c.rawPosition : 0;

        return {
          id: c.id,
          name: c.name,
          type: c.type,
          parentId: c.parentId ?? null,
          position: rawPos,
          topic: 'topic' in c ? (c.topic ?? null) : null,
          nsfw: 'nsfw' in c ? Boolean(c.nsfw) : false,
          rateLimitPerUser: 'rateLimitPerUser' in c ? (c.rateLimitPerUser ?? 0) : 0,
          overwrites,
        };
      });

    const snapshot: GuildBackupSnapshot = {
      id: `bkp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      guildId: guild.id,
      createdAt: Date.now(),
      createdBy,
      roles,
      channels,
    };

    const list = this.backups.get(guild.id) ?? [];
    list.push(snapshot);
    if (list.length > this.maxBackupsPerGuild) {
      list.shift();
    }
    this.backups.set(guild.id, list);

    return snapshot;
  }

  public listBackups(guildId: string): GuildBackupSnapshot[] {
    return [...(this.backups.get(guildId) ?? [])].reverse();
  }

  public getBackup(guildId: string, backupId: string): GuildBackupSnapshot | undefined {
    return (this.backups.get(guildId) ?? []).find((b) => b.id === backupId);
  }

  public async restoreBackup(
    guild: Guild,
    backupId: string,
    options?: { restoreRoles?: boolean; restoreChannels?: boolean; restorePermissions?: boolean }
  ): Promise<RestoreReport> {
    const report: RestoreReport = {
      restoredRoles: 0,
      restoredChannels: 0,
      restoredPermissions: 0,
      skippedItems: [],
    };

    const snapshot = this.getBackup(guild.id, backupId);
    if (!snapshot) {
      report.skippedItems.push(`Backup no encontrado: ${backupId}`);
      return report;
    }

    const botMember = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
    if (!botMember) {
      report.skippedItems.push('No se pudo obtener el miembro del bot en el servidor.');
      return report;
    }

    const doRoles = options?.restoreRoles ?? true;
    const doChannels = options?.restoreChannels ?? true;
    const doPermissions = options?.restorePermissions ?? true;

    const roleIdMap = new Map<string, string>();

    if (doRoles) {
      if (!botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
        report.skippedItems.push('Falta permiso ManageRoles para restaurar roles.');
      } else {
        for (const rSnap of snapshot.roles) {
          const existingByName = guild.roles.cache.find((r) => r.name === rSnap.name && !r.managed);
          if (existingByName) {
            roleIdMap.set(rSnap.id, existingByName.id);
            report.skippedItems.push(`Rol ya existente omitido: ${rSnap.name}`);
            continue;
          }

          const created = await guild.roles
            .create({
              name: rSnap.name,
              color: rSnap.color,
              hoist: rSnap.hoist,
              permissions: BigInt(rSnap.permissions),
              mentionable: rSnap.mentionable,
              reason: `[Hyperion Guard] Restauración de backup ${snapshot.id}`,
            })
            .catch(() => null);

          if (created) {
            roleIdMap.set(rSnap.id, created.id);
            report.restoredRoles++;
          } else {
            report.skippedItems.push(`No se pudo crear el rol: ${rSnap.name}`);
          }
        }
      }
    }

    const categoryMap = new Map<string, string>();

    if (doChannels) {
      if (!botMember.permissions.has(PermissionFlagsBits.ManageChannels)) {
        report.skippedItems.push('Falta permiso ManageChannels para restaurar canales.');
      } else {
        const categories = snapshot.channels.filter((c) => c.type === ChannelType.GuildCategory);
        for (const cat of categories) {
          const existingCat = guild.channels.cache.find(
            (c) => c.type === ChannelType.GuildCategory && c.name === cat.name
          );
          if (existingCat) {
            categoryMap.set(cat.id, existingCat.id);
            continue;
          }
          const createdCat = await guild.channels
            .create({
              name: cat.name,
              type: ChannelType.GuildCategory,
              reason: `[Hyperion Guard] Restauración de categoría ${snapshot.id}`,
            })
            .catch(() => null);

          if (createdCat) {
            categoryMap.set(cat.id, createdCat.id);
            report.restoredChannels++;
          }
        }

        const nonCategories = snapshot.channels.filter((c) => c.type !== ChannelType.GuildCategory);
        for (const ch of nonCategories) {
          const existingCh = guild.channels.cache.find(
            (c) => c.type === ch.type && c.name === ch.name
          );

          const targetChannel =
            existingCh ??
            (await guild.channels
              .create({
                name: ch.name,
                type:
                  ch.type === ChannelType.GuildForum
                    ? ChannelType.GuildForum
                    : ch.type === ChannelType.GuildVoice
                      ? ChannelType.GuildVoice
                      : ChannelType.GuildText,
                parent: ch.parentId ? categoryMap.get(ch.parentId) : undefined,
                topic: ch.type === ChannelType.GuildText ? (ch.topic ?? undefined) : undefined,
                nsfw: 'nsfw' in ch ? ch.nsfw : undefined,
                rateLimitPerUser:
                  ch.type === ChannelType.GuildText ? (ch.rateLimitPerUser ?? 0) : undefined,
                reason: `[Hyperion Guard] Restauración de canal ${snapshot.id}`,
              })
              .catch(() => null));

          if (!targetChannel) {
            report.skippedItems.push(`No se pudo restaurar el canal: ${ch.name}`);
            continue;
          }

          if (!existingCh) {
            report.restoredChannels++;
          }

          if (doPermissions && 'permissionOverwrites' in targetChannel && targetChannel.permissionOverwrites) {
            for (const ow of ch.overwrites) {
              const mappedId =
                ow.id === guild.id
                  ? guild.id
                  : roleIdMap.get(ow.id) ?? ow.id;

              const existsInGuild =
                mappedId === guild.id ||
                guild.roles.cache.has(mappedId) ||
                guild.members.cache.has(mappedId);

              if (!existsInGuild) continue;

              const allowFlags = Object.fromEntries(
                Object.entries(PermissionFlagsBits)
                  .filter(([, val]) => (BigInt(ow.allow) & val) === val)
                  .map(([key]) => [key, true])
              );

              await targetChannel.permissionOverwrites
                .edit(
                  mappedId,
                  allowFlags,
                  { reason: `[Hyperion Guard] Restaurar permisos ${snapshot.id}` }
                )
                .catch(() => null);

              report.restoredPermissions++;
            }
          }
        }
      }
    }

    return report;
  }
}