import { safeStorage } from 'electron';
import Store from 'electron-store';
import { AccountCredentials, StoredAccount } from '../shared/types';
import crypto from 'crypto';

interface EncryptedAccountData {
  email: string;
  encryptedTokens: string;
  expiresAt: number;
  addedAt: number;
}

interface StoreSchema {
  accounts: Record<string, EncryptedAccountData>;
}

/**
 * Secure token storage using Electron's safeStorage API.
 * Tokens are encrypted using OS-level security:
 * - macOS: Keychain
 * - Windows: DPAPI
 * - Linux: libsecret
 */
export class TokenStore {
  private store: Store<StoreSchema>;

  constructor() {
    this.store = new Store<StoreSchema>({
      name: 'chatbeacon-accounts',
      defaults: {
        accounts: {},
      },
    });
  }

  /**
   * Check if safe storage (OS keychain) is available
   */
  isEncryptionAvailable(): boolean {
    return safeStorage.isEncryptionAvailable();
  }

  /**
   * Generate a unique account ID
   */
  generateAccountId(): string {
    return crypto.randomUUID();
  }

  /**
   * Save account credentials securely
   */
  saveAccount(credentials: AccountCredentials): void {
    if (!this.isEncryptionAvailable()) {
      throw new Error(
        'Secure storage is not available. Cannot save credentials securely.'
      );
    }

    const tokensJson = JSON.stringify({
      accessToken: credentials.accessToken,
      refreshToken: credentials.refreshToken,
    });

    const encrypted = safeStorage.encryptString(tokensJson);
    const encryptedBase64 = encrypted.toString('base64');

    const accounts = this.store.get('accounts', {});
    accounts[credentials.accountId] = {
      email: credentials.email,
      encryptedTokens: encryptedBase64,
      expiresAt: credentials.expiresAt,
      addedAt: Date.now(),
    };

    this.store.set('accounts', accounts);
  }

  /**
   * Get account credentials by ID
   */
  getAccount(accountId: string): AccountCredentials | null {
    if (!this.isEncryptionAvailable()) {
      throw new Error('Secure storage is not available.');
    }

    const accounts = this.store.get('accounts', {});
    const data = accounts[accountId];

    if (!data) {
      return null;
    }

    try {
      const encryptedBuffer = Buffer.from(data.encryptedTokens, 'base64');
      const decrypted = safeStorage.decryptString(encryptedBuffer);
      const tokens = JSON.parse(decrypted);

      return {
        accountId,
        email: data.email,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresAt: data.expiresAt,
      };
    } catch (error) {
      console.error(`Failed to decrypt tokens for account ${accountId}:`, error);
      return null;
    }
  }

  /**
   * Update tokens for an existing account
   */
  updateTokens(
    accountId: string,
    accessToken: string,
    expiresAt: number,
    refreshToken?: string
  ): void {
    const existing = this.getAccount(accountId);
    if (!existing) {
      throw new Error(`Account ${accountId} not found`);
    }

    this.saveAccount({
      accountId,
      email: existing.email,
      accessToken,
      refreshToken: refreshToken || existing.refreshToken,
      expiresAt,
    });
  }

  /**
   * Remove an account
   */
  removeAccount(accountId: string): boolean {
    const accounts = this.store.get('accounts', {});
    if (!accounts[accountId]) {
      return false;
    }

    delete accounts[accountId];
    this.store.set('accounts', accounts);
    return true;
  }

  /**
   * List all stored accounts (without tokens)
   */
  listAccounts(): StoredAccount[] {
    const accounts = this.store.get('accounts', {});
    return Object.entries(accounts).map(([accountId, data]) => ({
      accountId,
      email: data.email,
      addedAt: data.addedAt,
    }));
  }

  /**
   * Get all account credentials (for polling service)
   */
  getAllCredentials(): AccountCredentials[] {
    const accounts = this.listAccounts();
    const credentials: AccountCredentials[] = [];

    for (const account of accounts) {
      const creds = this.getAccount(account.accountId);
      if (creds) {
        credentials.push(creds);
      }
    }

    return credentials;
  }

  /**
   * Check if an email is already registered
   */
  hasEmail(email: string): boolean {
    const accounts = this.listAccounts();
    return accounts.some(
      (acc) => acc.email.toLowerCase() === email.toLowerCase()
    );
  }

  /**
   * Clear all stored accounts
   */
  clearAll(): void {
    this.store.set('accounts', {});
  }
}

// Singleton instance
let tokenStoreInstance: TokenStore | null = null;

export function getTokenStore(): TokenStore {
  if (!tokenStoreInstance) {
    tokenStoreInstance = new TokenStore();
  }
  return tokenStoreInstance;
}
