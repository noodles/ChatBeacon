// Account and authentication types
export interface AccountCredentials {
  accountId: string;
  email: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

export interface StoredAccount {
  accountId: string;
  email: string;
  addedAt: number;
  lastSyncTime?: number;
}

// Google Chat API types
export interface Space {
  name: string;
  displayName?: string;
  type?: 'TYPE_UNSPECIFIED' | 'ROOM' | 'DM' | 'SPACE';
  spaceType?: string;
  singleUserBotDm?: boolean;
  spaceThreadingState?: string;
  spaceHistoryState?: string;
}

export interface SpaceReadState {
  name?: string;
  lastReadTime?: string;
}

export interface User {
  name?: string;
  displayName?: string;
  domainId?: string;
  type?: 'TYPE_UNSPECIFIED' | 'HUMAN' | 'BOT';
  isAnonymous?: boolean;
}

export interface Message {
  name?: string;
  sender?: User;
  createTime?: string;
  lastUpdateTime?: string;
  text?: string;
  formattedText?: string;
  cards?: unknown[];
  annotations?: unknown[];
  thread?: { name?: string };
  space?: Space;
  argumentText?: string;
  slashCommand?: unknown;
  attachment?: unknown[];
  matchedUrl?: unknown;
  threadReply?: boolean;
  clientAssignedMessageId?: string;
  emojiReactionSummaries?: unknown[];
  privateMessageViewer?: User;
  deletionMetadata?: unknown;
  quotedMessageMetadata?: unknown;
  attachedGifs?: unknown[];
  accessoryWidgets?: unknown[];
}

// Application types
export interface NewMessage {
  accountEmail: string;
  accountId: string;
  spaceName: string;
  spaceId: string;
  senderName: string;
  text: string;
  spaceUrl: string;
  messageId: string;
  createTime: string;
}

export interface NotificationPrefs {
  mutedSpaces: string[];
  mutedAccounts: string[];
  quietHoursEnabled: boolean;
  quietHoursStart: string; // "22:00"
  quietHoursEnd: string; // "08:00"
  pollingIntervalMs: number;
  showMessagePreview: boolean;
  playSound: boolean;
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  mutedSpaces: [],
  mutedAccounts: [],
  quietHoursEnabled: false,
  quietHoursStart: '22:00',
  quietHoursEnd: '08:00',
  pollingIntervalMs: 30000,
  showMessagePreview: true,
  playSound: true,
};

// IPC channel names
export const IPC_CHANNELS = {
  // Auth
  ADD_ACCOUNT: 'auth:add-account',
  REMOVE_ACCOUNT: 'auth:remove-account',
  GET_ACCOUNTS: 'auth:get-accounts',

  // Polling
  START_POLLING: 'poll:start',
  STOP_POLLING: 'poll:stop',
  POLL_STATUS: 'poll:status',
  FORCE_POLL: 'poll:force',

  // Notifications
  NEW_MESSAGE: 'notification:new-message',
  NOTIFICATION_CLICKED: 'notification:clicked',

  // Settings
  GET_SETTINGS: 'settings:get',
  UPDATE_SETTINGS: 'settings:update',

  // App
  QUIT_APP: 'app:quit',
  SHOW_WINDOW: 'app:show-window',
  HIDE_WINDOW: 'app:hide-window',
  GET_APP_INFO: 'app:info',
} as const;

// Poll status
export interface PollStatus {
  isPolling: boolean;
  lastPollTime: number | null;
  accountStatuses: Record<
    string,
    {
      email: string;
      lastPollTime: number | null;
      spacesCount: number;
      error?: string;
    }
  >;
}
