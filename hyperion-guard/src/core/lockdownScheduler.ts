import { Guild, PermissionFlagsBits } from 'discord.js';
import { StateStore } from './stateStore';

export type LockdownMode = 'NONE' | 'READ_ONLY' | 'INVITES_BLOCKED' | 'LOCKDOWN_FULL';

export interface ActiveLockdownSchedule {
  guildId: string;
  mode: LockdownMode;
  reason: string;
  startedAt: number;
  expiresAt?: number;
  activatedBy: string;
}

export class LockdownScheduler {
  private readonly schedules = new Map<string, ActiveLockdownSchedule>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly stateStore?: StateStore;

  constructor(stateStore?: StateStore) {
    this.stateStore = stateStore;
    if (this.stateStore) {
      const saved = this.stateStore.load();
      for (const [guildId, data] of Object.entries(saved.guilds)) {
        const extra = (data as unknown as { lockdownSchedule?: ActiveLockdownSchedule })
          .lockdownSchedule;
        if (extra && extra.mode !== 'NONE') {
          this.schedules.set(guildId, extra);
        }
      }
    }
  }

  private persistGuild(guildId: string): void {
    if (!this.stateStore) return;
    const current = this.stateStore.load();
    const existing = current.guilds[guildId];
    if (!existing) return;

    current.guilds[guildId] = {
      ...existing,
      lockdownSchedule: this.schedules.get(guildId) ?? null,
    } as typeof existing & { lockdownSchedule: ActiveLockdownSchedule | null };

    this.stateStore.save(current);
  }

  public getSchedule(guildId: string): ActiveLockdownSchedule | undefined {
    return this.schedules.get(guildId);
  }

  public async activate(
    guild: Guild,
    mode: Exclude<LockdownMode, 'NONE'>,
    options: { reason: string; activatedBy: string; durationMinutes?: number }
  ): Promise<boolean> {
    const botMember = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
    if (!botMember || !botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
      return false;
    }

    const everyone = guild.roles.everyone;
    let perms = everyone.permissions;

    if (mode === 'READ_ONLY' || mode === 'LOCKDOWN_FULL') {
      perms = perms.remove([
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.SendMessagesInThreads,
        PermissionFlagsBits.CreatePublicThreads,
        PermissionFlagsBits.CreatePrivateThreads,
        PermissionFlagsBits.AddReactions,
      ]);
    }

    if (mode === 'INVITES_BLOCKED' || mode === 'LOCKDOWN_FULL') {
      perms = perms.remove([PermissionFlagsBits.CreateInstantInvite]);
    }

    await everyone
      .setPermissions(perms, `[Hyperion Guard] ${mode}: ${options.reason}`)
      .catch(() => null);

    const now = Date.now();
    const durationMs =
      options.durationMinutes && options.durationMinutes > 0
        ? options.durationMinutes * 60 * 1000
        : undefined;

    const schedule: ActiveLockdownSchedule = {
      guildId: guild.id,
      mode,
      reason: options.reason,
      startedAt: now,
      expiresAt: durationMs ? now + durationMs : undefined,
      activatedBy: options.activatedBy,
    };

    this.schedules.set(guild.id, schedule);
    this.persistGuild(guild.id);

    const prevTimer = this.timers.get(guild.id);
    if (prevTimer) {
      clearTimeout(prevTimer);
      this.timers.delete(guild.id);
    }

    if (durationMs) {
      const timer = setTimeout(() => {
        void this.deactivate(guild);
      }, durationMs);
      this.timers.set(guild.id, timer);
    }

    return true;
  }

  public async deactivate(guild: Guild): Promise<boolean> {
    const prevTimer = this.timers.get(guild.id);
    if (prevTimer) {
      clearTimeout(prevTimer);
      this.timers.delete(guild.id);
    }

    const botMember = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
    if (!botMember || !botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
      return false;
    }

    const everyone = guild.roles.everyone;
    const restored = everyone.permissions.add([
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.SendMessagesInThreads,
      PermissionFlagsBits.CreatePublicThreads,
      PermissionFlagsBits.CreatePrivateThreads,
      PermissionFlagsBits.AddReactions,
      PermissionFlagsBits.CreateInstantInvite,
    ]);

    await everyone
      .setPermissions(restored, '[Hyperion Guard] Fin de modo de emergencia')
      .catch(() => null);

    this.schedules.delete(guild.id);
    this.persistGuild(guild.id);
    return true;
  }
}