import { PersistedGuildData, PersistedStateFile, StateStore } from './stateStore';

export interface PersistenceAdapter {
  loadAll(): Promise<PersistedStateFile>;
  saveAll(state: PersistedStateFile): Promise<void>;
  getGuild(guildId: string): Promise<PersistedGuildData | undefined>;
  upsertGuild(guildId: string, data: PersistedGuildData): Promise<void>;
}

export class JsonFilePersistenceAdapter implements PersistenceAdapter {
  constructor(private readonly store: StateStore) {}

  public async loadAll(): Promise<PersistedStateFile> {
    return this.store.load();
  }

  public async saveAll(state: PersistedStateFile): Promise<void> {
    this.store.save(state);
  }

  public async getGuild(guildId: string): Promise<PersistedGuildData | undefined> {
    const state = this.store.load();
    return state.guilds[guildId];
  }

  public async upsertGuild(guildId: string, data: PersistedGuildData): Promise<void> {
    const state = this.store.load();
    state.guilds[guildId] = data;
    this.store.save(state);
  }
}