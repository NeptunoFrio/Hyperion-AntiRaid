export type ThreatCategory =
  | 'ANTI_RAID'
  | 'ANTI_NUKE'
  | 'ANTI_SPAM'
  | 'ANTI_PHISHING'
  | 'ANTI_IMPERSONATION'
  | 'PERMISSIONS'
  | 'ACCOUNT_GUARD'
  | 'WEBHOOK_GUARD'
  | 'INVITE_GUARD'
  | 'CHANNEL_GUARD'
  | 'ROLE_GUARD'
  | 'MEMBER_GUARD'
  | 'MULTIMEDIA_GUARD';

export type ResponseAction =
  | 'NONE'
  | 'LOG_ONLY'
  | 'TIMEOUT'
  | 'QUARANTINE'
  | 'STRIP_ROLES'
  | 'KICK'
  | 'BAN';

export interface ThreatSignal {
  guildId: string;
  actorId?: string;
  targetId?: string;
  channelId?: string;
  category: ThreatCategory;
  detector: string;
  signalStrength: number;
  confidence: number;
  reason: string;
  timestamp: number;
  metadata?: Record<string, unknown>;
}

export interface RiskAssessment {
  guildId: string;
  actorId?: string;
  targetId?: string;
  category: ThreatCategory;
  riskScore: number;
  confidence: number;
  reasons: string[];
  signalCount: number;
  timestamp: number;
}

export interface PolicyContext {
  isProtectedActor: boolean;
  strictMode: boolean;
}

export interface PolicyDecision {
  action: ResponseAction;
  durationMs?: number;
  triggerLockdown: boolean;
  reason: string;
}