import { Notification, shell, nativeImage, app } from 'electron';
import * as path from 'path';
import { NewMessage, NotificationPrefs } from '../shared/types';

/**
 * Service for handling native OS notifications
 */
export class NotificationService {
  private prefs: NotificationPrefs;
  private recentNotifications: Map<string, number> = new Map(); // messageId -> timestamp
  private cleanupInterval: NodeJS.Timeout | null = null;

  constructor(prefs: NotificationPrefs) {
    this.prefs = prefs;
    this.startCleanupTimer();
  }

  /**
   * Update notification preferences
   */
  updatePrefs(prefs: Partial<NotificationPrefs>): void {
    this.prefs = { ...this.prefs, ...prefs };
  }

  /**
   * Show a notification for a new message
   */
  showMessageNotification(
    message: NewMessage,
    onClick?: () => void
  ): Notification | null {
    if (!this.shouldNotify(message)) {
      return null;
    }

    // Prevent duplicate notifications
    if (this.recentNotifications.has(message.messageId)) {
      return null;
    }

    const title = this.formatTitle(message);
    const body = this.formatBody(message);

    const notification = new Notification({
      title,
      subtitle: message.accountEmail, // Shows which account on macOS
      body,
      silent: !this.prefs.playSound,
      icon: this.getIcon(),
      urgency: 'normal',
      timeoutType: 'default',
    });

    notification.on('click', () => {
      // Open Google Chat to the specific space
      shell.openExternal(message.spaceUrl);
      onClick?.();
    });

    notification.on('close', () => {
      // Notification was dismissed
    });

    notification.show();

    // Track to prevent duplicates
    this.recentNotifications.set(message.messageId, Date.now());

    return notification;
  }

  /**
   * Show a batch notification when there are many new messages
   */
  showBatchNotification(
    messages: NewMessage[],
    onClick?: () => void
  ): Notification | null {
    if (messages.length === 0) {
      return null;
    }

    if (messages.length === 1) {
      return this.showMessageNotification(messages[0], onClick);
    }

    // Group by account
    const byAccount = new Map<string, NewMessage[]>();
    for (const msg of messages) {
      const existing = byAccount.get(msg.accountEmail) || [];
      existing.push(msg);
      byAccount.set(msg.accountEmail, existing);
    }

    // Format summary
    const accountSummaries: string[] = [];
    for (const [email, msgs] of byAccount) {
      const spaceCount = new Set(msgs.map((m) => m.spaceId)).size;
      accountSummaries.push(
        `${msgs.length} message${msgs.length > 1 ? 's' : ''} in ${spaceCount} space${spaceCount > 1 ? 's' : ''}`
      );
    }

    const notification = new Notification({
      title: `${messages.length} new messages`,
      body: accountSummaries.join('\n'),
      silent: !this.prefs.playSound,
      icon: this.getIcon(),
      urgency: 'normal',
    });

    notification.on('click', () => {
      // Open Google Chat main page
      shell.openExternal('https://chat.google.com');
      onClick?.();
    });

    notification.show();

    // Track all messages
    for (const msg of messages) {
      this.recentNotifications.set(msg.messageId, Date.now());
    }

    return notification;
  }

  /**
   * Check if we should show a notification for this message
   */
  private shouldNotify(message: NewMessage): boolean {
    // Check if space is muted
    if (this.prefs.mutedSpaces.includes(message.spaceId)) {
      return false;
    }

    // Check if account is muted
    if (this.prefs.mutedAccounts.includes(message.accountId)) {
      return false;
    }

    // Check quiet hours
    if (this.isQuietHours()) {
      return false;
    }

    return true;
  }

  /**
   * Check if current time is within quiet hours
   */
  private isQuietHours(): boolean {
    if (!this.prefs.quietHoursEnabled) {
      return false;
    }

    const now = new Date();
    const currentMinutes = now.getHours() * 60 + now.getMinutes();

    const [startHour, startMin] = this.prefs.quietHoursStart
      .split(':')
      .map(Number);
    const [endHour, endMin] = this.prefs.quietHoursEnd.split(':').map(Number);

    const startMinutes = startHour * 60 + startMin;
    const endMinutes = endHour * 60 + endMin;

    // Handle overnight quiet hours (e.g., 22:00 - 08:00)
    if (startMinutes > endMinutes) {
      return currentMinutes >= startMinutes || currentMinutes < endMinutes;
    }

    // Normal range (e.g., 13:00 - 14:00)
    return currentMinutes >= startMinutes && currentMinutes < endMinutes;
  }

  /**
   * Format notification title
   */
  private formatTitle(message: NewMessage): string {
    return `${message.senderName} in ${message.spaceName}`;
  }

  /**
   * Format notification body
   */
  private formatBody(message: NewMessage): string {
    if (!this.prefs.showMessagePreview) {
      return 'New message';
    }

    // Truncate long messages
    const maxLength = 150;
    let text = message.text;

    if (text.length > maxLength) {
      text = text.substring(0, maxLength - 3) + '...';
    }

    return text;
  }

  /**
   * Get notification icon
   */
  private getIcon(): Electron.NativeImage | undefined {
    // Try to load app icon
    const iconPaths = [
      path.join(app.getAppPath(), 'build', 'icon.png'),
      path.join(__dirname, '..', '..', 'build', 'icon.png'),
    ];

    for (const iconPath of iconPaths) {
      try {
        const icon = nativeImage.createFromPath(iconPath);
        if (!icon.isEmpty()) {
          return icon;
        }
      } catch {
        // Icon not found, continue
      }
    }

    return undefined;
  }

  /**
   * Start timer to clean up old notification tracking
   */
  private startCleanupTimer(): void {
    // Clean up every 5 minutes
    this.cleanupInterval = setInterval(() => {
      const cutoff = Date.now() - 10 * 60 * 1000; // 10 minutes
      for (const [messageId, timestamp] of this.recentNotifications) {
        if (timestamp < cutoff) {
          this.recentNotifications.delete(messageId);
        }
      }
    }, 5 * 60 * 1000);
  }

  /**
   * Stop the cleanup timer
   */
  destroy(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
  }

  /**
   * Check if notifications are supported on this platform
   */
  static isSupported(): boolean {
    return Notification.isSupported();
  }
}
