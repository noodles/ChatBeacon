import Store from 'electron-store';
import { NotificationPrefs, DEFAULT_NOTIFICATION_PREFS } from '../shared/types';

interface SettingsSchema {
  notifications: NotificationPrefs;
  window: {
    width: number;
    height: number;
    x?: number;
    y?: number;
  };
  general: {
    launchAtLogin: boolean;
    showInDock: boolean;
    startMinimized: boolean;
  };
}

const DEFAULT_SETTINGS: SettingsSchema = {
  notifications: DEFAULT_NOTIFICATION_PREFS,
  window: {
    width: 400,
    height: 600,
  },
  general: {
    launchAtLogin: false,
    showInDock: true,
    startMinimized: false,
  },
};

/**
 * Store for application settings (non-sensitive data)
 */
export class SettingsStore {
  private store: Store<SettingsSchema>;

  constructor() {
    this.store = new Store<SettingsSchema>({
      name: 'chatbeacon-settings',
      defaults: DEFAULT_SETTINGS,
    });
  }

  // Notification settings
  getNotificationPrefs(): NotificationPrefs {
    return this.store.get('notifications', DEFAULT_NOTIFICATION_PREFS);
  }

  setNotificationPrefs(prefs: Partial<NotificationPrefs>): NotificationPrefs {
    const current = this.getNotificationPrefs();
    const updated = { ...current, ...prefs };
    this.store.set('notifications', updated);
    return updated;
  }

  // Window settings
  getWindowBounds(): SettingsSchema['window'] {
    return this.store.get('window', DEFAULT_SETTINGS.window);
  }

  setWindowBounds(bounds: Partial<SettingsSchema['window']>): void {
    const current = this.getWindowBounds();
    this.store.set('window', { ...current, ...bounds });
  }

  // General settings
  getGeneralSettings(): SettingsSchema['general'] {
    return this.store.get('general', DEFAULT_SETTINGS.general);
  }

  setGeneralSettings(settings: Partial<SettingsSchema['general']>): void {
    const current = this.getGeneralSettings();
    this.store.set('general', { ...current, ...settings });
  }

  // Mute/unmute helpers
  muteSpace(spaceId: string): void {
    const prefs = this.getNotificationPrefs();
    if (!prefs.mutedSpaces.includes(spaceId)) {
      prefs.mutedSpaces.push(spaceId);
      this.store.set('notifications', prefs);
    }
  }

  unmuteSpace(spaceId: string): void {
    const prefs = this.getNotificationPrefs();
    prefs.mutedSpaces = prefs.mutedSpaces.filter((id) => id !== spaceId);
    this.store.set('notifications', prefs);
  }

  muteAccount(accountId: string): void {
    const prefs = this.getNotificationPrefs();
    if (!prefs.mutedAccounts.includes(accountId)) {
      prefs.mutedAccounts.push(accountId);
      this.store.set('notifications', prefs);
    }
  }

  unmuteAccount(accountId: string): void {
    const prefs = this.getNotificationPrefs();
    prefs.mutedAccounts = prefs.mutedAccounts.filter((id) => id !== accountId);
    this.store.set('notifications', prefs);
  }

  // Reset to defaults
  resetToDefaults(): void {
    this.store.clear();
  }
}

// Singleton instance
let settingsStoreInstance: SettingsStore | null = null;

export function getSettingsStore(): SettingsStore {
  if (!settingsStoreInstance) {
    settingsStoreInstance = new SettingsStore();
  }
  return settingsStoreInstance;
}
