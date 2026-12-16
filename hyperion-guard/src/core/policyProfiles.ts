import { SecurityCore } from './securityCore';
import { ThreatCategory } from './types';

export type SecurityProfileName = 'relaxed' | 'balanced' | 'strict' | 'raid_mode';

const ALL_CATEGORIES: ThreatCategory[] = [
  'ANTI_RAID',
  'ANTI_NUKE',
  'ANTI_SPAM',
  'ANTI_PHISHING',
  'ANTI_IMPERSONATION',
  'PERMISSIONS',
  'ACCOUNT_GUARD',
  'WEBHOOK_GUARD',
  'INVITE_GUARD',
  'CHANNEL_GUARD',
  'ROLE_GUARD',
  'MEMBER_GUARD',
  'MULTIMEDIA_GUARD',
];

export class PolicyProfiles {
  constructor(private readonly securityCore: SecurityCore) {}

  public applyProfile(guildId: string, profile: SecurityProfileName): void {
    const cfg = this.securityCore.getGuildConfig(guildId);

    for (const cat of ALL_CATEGORIES) {
      cfg.enabledModules[cat] = true;
    }

    if (profile === 'relaxed') {
      cfg.strictMode = false;
      cfg.enabledModules.ACCOUNT_GUARD = false;
      cfg.enabledModules.MULTIMEDIA_GUARD = false;
    } else if (profile === 'balanced') {
      cfg.strictMode = false;
    } else if (profile === 'strict') {
      cfg.strictMode = true;
    } else if (profile === 'raid_mode') {
      cfg.strictMode = true;
      cfg.enabledModules.ANTI_RAID = true;
      cfg.enabledModules.ANTI_SPAM = true;
      cfg.enabledModules.INVITE_GUARD = true;
      cfg.enabledModules.ACCOUNT_GUARD = true;
    }
  }
}