import { Client, Events, Guild, GuildMember } from 'discord.js';
import { SecurityCore } from '../core/securityCore';

interface NameChangeEntry {
  timestamps: number[];
}

export class AccountGuardDetector {
  private readonly nameChanges = new Map<string, NameChangeEntry>();
  private readonly minAccountAgeMs = 3 * 24 * 60 * 60 * 1000;
  private readonly nameChangeWindowMs = 60000;
  private readonly maxNameChanges = 4;

  constructor(private readonly securityCore: SecurityCore) {}

  public register(client: Client): void {
    client.on(Events.GuildMemberAdd, async (member: GuildMember) => {
      if (!member?.guild || member.user.bot) return;
      await this.inspectNewMember(member.guild, member);
    });

    client.on(Events.GuildMemberUpdate, async (oldMember, newMember) => {
      if (!newMember?.guild || newMember.user?.bot) return;
      const fullNew = newMember.partial
        ? await newMember.fetch().catch(() => null)
        : newMember;
      if (!fullNew) return;

      const oldNick = oldMember.nickname ?? oldMember.user?.username ?? '';
      const newNick = fullNew.nickname ?? fullNew.user.username;
      if (oldNick !== newNick) {
        await this.inspectNameChurn(fullNew.guild, fullNew, oldNick, newNick);
      }
    });
  }

  private async inspectNewMember(guild: Guild, member: GuildMember): Promise<void> {
    const now = Date.now();
    const ageMs = Math.max(0, now - member.user.createdTimestamp);
    const hasDefaultAvatar = member.user.avatar === null;

    const reasons: string[] = [];
    let strength = 0;
    let confidence = 0.5;

    if (ageMs < this.minAccountAgeMs) {
      const hours = Math.floor(ageMs / 3600000);
      strength += ageMs < 24 * 60 * 60 * 1000 ? 55 : 40;
      confidence = Math.max(confidence, 0.75);
      reasons.push(`Cuenta nueva (${hours}h de antigüedad)`);
    }

    if (hasDefaultAvatar) {
      strength += 20;
      confidence = Math.max(confidence, 0.6);
      reasons.push('Cuenta sin avatar personalizado');
    }

    if (reasons.length === 0) return;

    await this.securityCore.emitSignal({
      guildId: guild.id,
      actorId: member.id,
      category: 'ACCOUNT_GUARD',
      detector: 'AccountGuardDetector.NewAccountProfile',
      signalStrength: Math.min(85, strength),
      confidence: Math.min(0.9, confidence),
      reason: reasons.join(' + '),
      timestamp: now,
      metadata: {
        ageMs,
        hasDefaultAvatar,
        username: member.user.username,
      },
    });
  }

  private async inspectNameChurn(
    guild: Guild,
    member: GuildMember,
    oldName: string,
    newName: string
  ): Promise<void> {
    const now = Date.now();
    const key = `${guild.id}:${member.id}`;
    const current = this.nameChanges.get(key) ?? { timestamps: [] };
    const recent = current.timestamps.filter((t) => now - t <= this.nameChangeWindowMs);
    recent.push(now);
    this.nameChanges.set(key, { timestamps: recent });

    if (recent.length < this.maxNameChanges) return;

    await this.securityCore.emitSignal({
      guildId: guild.id,
      actorId: member.id,
      category: 'ACCOUNT_GUARD',
      detector: 'AccountGuardDetector.NameChurn',
      signalStrength: 60,
      confidence: 0.76,
      reason: `${recent.length} cambios de nombre/apodo en ${this.nameChangeWindowMs / 1000}s`,
      timestamp: now,
      metadata: {
        oldName,
        newName,
        changesCount: recent.length,
      },
    });
  }
}