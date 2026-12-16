import { Client, Events, Guild, GuildMember } from 'discord.js';
import { SecurityCore } from '../core/securityCore';

function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function similarityRatio(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;

  const matrix: number[][] = Array.from({ length: a.length + 1 }, () =>
    Array(b.length + 1).fill(0)
  );

  for (let i = 0; i <= a.length; i++) matrix[i][0] = i;
  for (let j = 0; j <= b.length; j++) matrix[0][j] = j;

  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }

  const maxLen = Math.max(a.length, b.length);
  return maxLen === 0 ? 1 : (maxLen - matrix[a.length][b.length]) / maxLen;
}

export class AntiImpersonationDetector {
  private readonly protectedNames = new Set<string>();

  constructor(private readonly securityCore: SecurityCore) {}

  public protectName(name: string): void {
    const clean = normalizeName(name);
    if (clean.length >= 2) {
      this.protectedNames.add(clean);
    }
  }

  public register(client: Client): void {
    client.on(Events.GuildMemberAdd, async (member: GuildMember) => {
      if (!member?.guild || member.user.bot) return;
      await this.inspectMember(member.guild, member, member.displayName);
    });

    client.on(Events.GuildMemberUpdate, async (_oldMember, newMember) => {
      if (!newMember?.guild || newMember.user?.bot) return;
      const fullMember = newMember.partial
        ? await newMember.fetch().catch(() => null)
        : newMember;
      if (!fullMember) return;
      await this.inspectMember(fullMember.guild, fullMember, fullMember.displayName);
    });
  }

  private collectTargets(guild: Guild, candidateId: string): string[] {
    const targets = new Set<string>(this.protectedNames);

    for (const member of guild.members.cache.values()) {
      if (member.id === candidateId) continue;
      if (
        member.permissions.has('Administrator') ||
        member.permissions.has('ModerateMembers') ||
        member.permissions.has('ManageGuild') ||
        member.user.bot
      ) {
        const uNorm = normalizeName(member.user.username);
        const dNorm = normalizeName(member.displayName);
        if (uNorm.length >= 3) targets.add(uNorm);
        if (dNorm.length >= 3) targets.add(dNorm);
      }
    }

    return Array.from(targets);
  }

  private async inspectMember(
    guild: Guild,
    member: GuildMember,
    displayName: string
  ): Promise<void> {
    const candidateNames = [
      normalizeName(member.user.username),
      normalizeName(displayName),
    ].filter((n) => n.length >= 3);

    if (candidateNames.length === 0) return;

    const targets = this.collectTargets(guild, member.id);
    let bestScore = 0;
    let matchedTarget = '';

    for (const cand of candidateNames) {
      for (const target of targets) {
        const score = similarityRatio(cand, target);
        if (score > bestScore) {
          bestScore = score;
          matchedTarget = target;
        }
      }
    }

    const lowerRaw = `${member.user.username} ${displayName}`.toLowerCase();
    const fakeSupportClaim =
      (lowerRaw.includes('support') || lowerRaw.includes('admin') || lowerRaw.includes('mod')) &&
      bestScore >= 0.72;

    if (bestScore < 0.82 && !fakeSupportClaim) return;

    const strength = fakeSupportClaim
      ? 80
      : Math.min(90, Math.round(60 + bestScore * 30));
    const confidence = fakeSupportClaim
      ? 0.85
      : Math.min(0.92, Number(bestScore.toFixed(2)));

    await this.securityCore.emitSignal({
      guildId: guild.id,
      actorId: member.id,
      category: 'ANTI_IMPERSONATION',
      detector: 'AntiImpersonationDetector.NameSimilarity',
      signalStrength: strength,
      confidence,
      reason: `Nombre similar (${Math.round(bestScore * 100)}%) a identidad protegida "${matchedTarget}"`,
      timestamp: Date.now(),
      metadata: {
        username: member.user.username,
        displayName,
        matchedTarget,
        similarity: bestScore,
      },
    });
  }
}