import { Guild } from 'discord.js';
import { BackupEngine, GuildBackupSnapshot, RestoreReport } from './backupEngine';

export interface SnapshotDiffResult {
  baseBackupId: string;
  targetBackupId: string;
  addedRoles: string[];
  removedRoles: string[];
  addedChannels: string[];
  removedChannels: string[];
}

export class SnapshotDiffEngine {
  constructor(private readonly backupEngine: BackupEngine) {}

  public diff(base: GuildBackupSnapshot, target: GuildBackupSnapshot): SnapshotDiffResult {
    const baseRoleNames = new Set(base.roles.map((r) => r.name));
    const targetRoleNames = new Set(target.roles.map((r) => r.name));

    const addedRoles = Array.from(targetRoleNames).filter((name) => !baseRoleNames.has(name));
    const removedRoles = Array.from(baseRoleNames).filter((name) => !targetRoleNames.has(name));

    const baseChannelKeys = new Set(base.channels.map((c) => `${c.type}:${c.name}`));
    const targetChannelKeys = new Set(target.channels.map((c) => `${c.type}:${c.name}`));

    const addedChannels = Array.from(targetChannelKeys)
      .filter((k) => !baseChannelKeys.has(k))
      .map((k) => k.split(':').slice(1).join(':'));

    const removedChannels = Array.from(baseChannelKeys)
      .filter((k) => !targetChannelKeys.has(k))
      .map((k) => k.split(':').slice(1).join(':'));

    return {
      baseBackupId: base.id,
      targetBackupId: target.id,
      addedRoles,
      removedRoles,
      addedChannels,
      removedChannels,
    };
  }

  public async partialRestore(
    guild: Guild,
    backupId: string,
    scope: 'ROLES_ONLY' | 'CHANNELS_ONLY' | 'PERMISSIONS_ONLY'
  ): Promise<RestoreReport> {
    if (scope === 'ROLES_ONLY') {
      return this.backupEngine.restoreBackup(guild, backupId, {
        restoreRoles: true,
        restoreChannels: false,
        restorePermissions: false,
      });
    }

    if (scope === 'CHANNELS_ONLY') {
      return this.backupEngine.restoreBackup(guild, backupId, {
        restoreRoles: false,
        restoreChannels: true,
        restorePermissions: false,
      });
    }

    return this.backupEngine.restoreBackup(guild, backupId, {
      restoreRoles: false,
      restoreChannels: false,
      restorePermissions: true,
    });
  }
}