import fs from 'node:fs';
import path from 'node:path';
import { GuildSecurityConfig } from './securityCore';
import { IncidentRecord } from './auditEngine';
import { GuildBackupSnapshot } from './backupEngine';

export interface PersistedGuildData {
  config: GuildSecurityConfig;
  logChannelId?: string;
  quarantineRoleId?: string;
  incidents: IncidentRecord[];
  backups: GuildBackupSnapshot[];
}

export interface PersistedStateFile {
  guilds: Record<string, PersistedGuildData>;
}

export class StateStore {
  private readonly filePath: string;
  private readonly tmpPath: string;

  constructor(dataDir?: string) {
    const baseDir = dataDir ?? path.resolve(process.cwd(), 'data');
    this.filePath = path.join(baseDir, 'hyperion-state.json');
    this.tmpPath = path.join(baseDir, 'hyperion-state.json.tmp');
    fs.mkdirSync(baseDir, { recursive: true });
  }

  public load(): PersistedStateFile {
    if (!fs.existsSync(this.filePath)) {
      return { guilds: {} };
    }

    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as PersistedStateFile;
      if (!parsed || typeof parsed !== 'object' || !parsed.guilds) {
        return { guilds: {} };
      }
      return parsed;
    } catch {
      return { guilds: {} };
    }
  }

  public save(state: PersistedStateFile): void {
    const serialized = JSON.stringify(state, null, 2);
    fs.writeFileSync(this.tmpPath, serialized, 'utf8');
    fs.renameSync(this.tmpPath, this.filePath);
  }
}