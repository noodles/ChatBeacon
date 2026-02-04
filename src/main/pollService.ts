import { ChatApiClient } from './chatApi';
import { getAuthenticatedClient } from './auth';
import { getTokenStore } from './tokenStore';
import {
  NewMessage,
  PollStatus,
  Space,
  AccountCredentials,
} from '../shared/types';

interface SpaceState {
  lastReadTime: string;
  lastPollTime: string;
}

interface AccountState {
  spaces: Map<string, SpaceState>;
  lastPollTime: number | null;
  spacesCount: number;
  error?: string;
}

/**
 * Service that polls Google Chat API for new messages across all accounts
 */
export class PollService {
  private accountStates: Map<string, AccountState> = new Map();
  private knownMessageIds: Set<string> = new Set();
  private intervalId: NodeJS.Timeout | null = null;
  private isPolling: boolean = false;
  private pollIntervalMs: number;
  private onNewMessages?: (messages: NewMessage[]) => void;

  // Keep track of message IDs for deduplication (max size to prevent memory issues)
  private readonly MAX_KNOWN_MESSAGES = 10000;

  constructor(pollIntervalMs: number = 30000) {
    this.pollIntervalMs = pollIntervalMs;
  }

  /**
   * Set callback for when new messages are detected
   */
  setMessageHandler(handler: (messages: NewMessage[]) => void): void {
    this.onNewMessages = handler;
  }

  /**
   * Update polling interval
   */
  setPollingInterval(intervalMs: number): void {
    this.pollIntervalMs = intervalMs;

    // Restart polling if currently active
    if (this.intervalId) {
      this.stop();
      this.start();
    }
  }

  /**
   * Start polling all accounts
   */
  start(): void {
    if (this.intervalId) {
      return; // Already running
    }

    console.log(`Starting poll service with ${this.pollIntervalMs}ms interval`);

    // Do an initial poll immediately
    this.pollAllAccounts();

    // Then poll at regular intervals
    this.intervalId = setInterval(() => {
      this.pollAllAccounts();
    }, this.pollIntervalMs);
  }

  /**
   * Stop polling
   */
  stop(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    this.isPolling = false;
    console.log('Poll service stopped');
  }

  /**
   * Force an immediate poll of all accounts
   */
  async forcePoll(): Promise<NewMessage[]> {
    return this.pollAllAccounts();
  }

  /**
   * Get current polling status
   */
  getStatus(): PollStatus {
    const accountStatuses: PollStatus['accountStatuses'] = {};

    const tokenStore = getTokenStore();
    const accounts = tokenStore.listAccounts();

    for (const account of accounts) {
      const state = this.accountStates.get(account.accountId);
      accountStatuses[account.accountId] = {
        email: account.email,
        lastPollTime: state?.lastPollTime || null,
        spacesCount: state?.spacesCount || 0,
        error: state?.error,
      };
    }

    return {
      isPolling: this.isPolling,
      lastPollTime: this.getLastPollTime(),
      accountStatuses,
    };
  }

  /**
   * Poll all connected accounts for new messages
   */
  private async pollAllAccounts(): Promise<NewMessage[]> {
    if (this.isPolling) {
      console.log('Poll already in progress, skipping');
      return [];
    }

    this.isPolling = true;
    const allNewMessages: NewMessage[] = [];

    try {
      const tokenStore = getTokenStore();
      const credentials = tokenStore.getAllCredentials();

      if (credentials.length === 0) {
        console.log('No accounts configured, skipping poll');
        return [];
      }

      // Poll accounts in parallel
      const pollPromises = credentials.map((creds) =>
        this.pollAccount(creds).catch((error) => {
          console.error(`Error polling account ${creds.email}:`, error);
          this.updateAccountError(creds.accountId, error.message);
          return [] as NewMessage[];
        })
      );

      const results = await Promise.all(pollPromises);

      for (const messages of results) {
        allNewMessages.push(...messages);
      }

      // Notify handler if we have new messages
      if (allNewMessages.length > 0 && this.onNewMessages) {
        this.onNewMessages(allNewMessages);
      }

      // Clean up old message IDs to prevent memory growth
      this.cleanupKnownMessages();
    } finally {
      this.isPolling = false;
    }

    return allNewMessages;
  }

  /**
   * Poll a single account for new messages
   */
  private async pollAccount(
    credentials: AccountCredentials
  ): Promise<NewMessage[]> {
    const newMessages: NewMessage[] = [];

    // Get authenticated client
    const authClient = await getAuthenticatedClient(credentials.accountId);
    const chatClient = new ChatApiClient(authClient, credentials.email);

    // Initialize account state if needed
    if (!this.accountStates.has(credentials.accountId)) {
      this.accountStates.set(credentials.accountId, {
        spaces: new Map(),
        lastPollTime: null,
        spacesCount: 0,
      });
    }

    const accountState = this.accountStates.get(credentials.accountId)!;

    // List all spaces
    const spaces = await chatClient.listSpaces();
    accountState.spacesCount = spaces.length;

    // Poll each space for new messages
    for (const space of spaces) {
      try {
        const messages = await this.pollSpace(
          chatClient,
          space,
          credentials,
          accountState
        );
        newMessages.push(...messages);
      } catch (error) {
        console.error(
          `Error polling space ${space.displayName || space.name}:`,
          error
        );
      }
    }

    // Update account state
    accountState.lastPollTime = Date.now();
    accountState.error = undefined;

    return newMessages;
  }

  /**
   * Poll a single space for new messages
   */
  private async pollSpace(
    client: ChatApiClient,
    space: Space,
    credentials: AccountCredentials,
    accountState: AccountState
  ): Promise<NewMessage[]> {
    const newMessages: NewMessage[] = [];
    const spaceId = space.name.split('/')[1];

    // Get space state
    let spaceState = accountState.spaces.get(space.name);

    if (!spaceState) {
      // First time polling this space - get read state from API
      const readState = await client.getSpaceReadState(space.name);
      spaceState = {
        lastReadTime:
          readState.lastReadTime || new Date(0).toISOString(),
        lastPollTime: new Date(0).toISOString(),
      };
      accountState.spaces.set(space.name, spaceState);
    }

    // Use the later of lastReadTime and lastPollTime as our baseline
    // This ensures we don't re-notify for messages we've already seen
    const baselineTime =
      spaceState.lastPollTime > spaceState.lastReadTime
        ? spaceState.lastPollTime
        : spaceState.lastReadTime;

    // Get messages after baseline
    const messages = await client.getMessagesAfter(space.name, baselineTime);

    // Process messages
    for (const msg of messages) {
      // Skip if already seen (dedup)
      if (msg.name && this.knownMessageIds.has(msg.name)) {
        continue;
      }

      // Skip own messages (check sender email if available)
      // Note: The API doesn't always provide full sender info for own messages
      const senderDisplayName = msg.sender?.displayName || 'Unknown';

      // Track message
      if (msg.name) {
        this.knownMessageIds.add(msg.name);
      }

      // Create new message object
      const newMessage: NewMessage = {
        accountEmail: credentials.email,
        accountId: credentials.accountId,
        spaceName: client.getSpaceDisplayName(space),
        spaceId,
        senderName: senderDisplayName,
        text: msg.text || msg.formattedText || '[No text content]',
        spaceUrl: ChatApiClient.getSpaceUrl(space.name),
        messageId: msg.name || `${space.name}-${msg.createTime}`,
        createTime: msg.createTime || new Date().toISOString(),
      };

      newMessages.push(newMessage);
    }

    // Update space state with current time
    spaceState.lastPollTime = new Date().toISOString();

    return newMessages;
  }

  /**
   * Update error state for an account
   */
  private updateAccountError(accountId: string, error: string): void {
    let state = this.accountStates.get(accountId);
    if (!state) {
      state = {
        spaces: new Map(),
        lastPollTime: null,
        spacesCount: 0,
      };
      this.accountStates.set(accountId, state);
    }
    state.error = error;
  }

  /**
   * Get the most recent poll time across all accounts
   */
  private getLastPollTime(): number | null {
    let latest: number | null = null;

    for (const state of this.accountStates.values()) {
      if (state.lastPollTime && (!latest || state.lastPollTime > latest)) {
        latest = state.lastPollTime;
      }
    }

    return latest;
  }

  /**
   * Clean up old message IDs to prevent memory growth
   */
  private cleanupKnownMessages(): void {
    if (this.knownMessageIds.size > this.MAX_KNOWN_MESSAGES) {
      // Keep the most recent half
      const idsArray = Array.from(this.knownMessageIds);
      const toKeep = idsArray.slice(-this.MAX_KNOWN_MESSAGES / 2);
      this.knownMessageIds = new Set(toKeep);
      console.log(
        `Cleaned up known messages: ${idsArray.length} -> ${this.knownMessageIds.size}`
      );
    }
  }

  /**
   * Reset state for an account (e.g., after re-authentication)
   */
  resetAccountState(accountId: string): void {
    this.accountStates.delete(accountId);
  }

  /**
   * Clear all state
   */
  clearAllState(): void {
    this.accountStates.clear();
    this.knownMessageIds.clear();
  }
}

// Singleton instance
let pollServiceInstance: PollService | null = null;

export function getPollService(pollIntervalMs?: number): PollService {
  if (!pollServiceInstance) {
    pollServiceInstance = new PollService(pollIntervalMs);
  }
  return pollServiceInstance;
}
