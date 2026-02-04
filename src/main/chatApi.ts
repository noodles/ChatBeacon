import { google, chat_v1 } from 'googleapis';
import { OAuth2Client } from 'google-auth-library';
import { Space, SpaceReadState, Message, User } from '../shared/types';

/**
 * Wrapper for Google Chat API operations
 */
export class ChatApiClient {
  private chat: chat_v1.Chat;
  private auth: OAuth2Client;
  private accountEmail: string;

  constructor(auth: OAuth2Client, accountEmail: string) {
    this.chat = google.chat({ version: 'v1', auth });
    this.auth = auth;
    this.accountEmail = accountEmail;
  }

  /**
   * List all spaces (rooms, DMs, group chats) the user belongs to
   */
  async listSpaces(): Promise<Space[]> {
    const spaces: Space[] = [];
    let pageToken: string | undefined;

    do {
      const response = await this.chat.spaces.list({
        pageSize: 1000,
        pageToken,
      });

      if (response.data.spaces) {
        for (const space of response.data.spaces) {
          spaces.push({
            name: space.name || '',
            displayName: space.displayName || undefined,
            type: space.type as Space['type'],
            spaceType: space.spaceType || undefined,
            singleUserBotDm: space.singleUserBotDm || undefined,
            spaceThreadingState: space.spaceThreadingState || undefined,
            spaceHistoryState: space.spaceHistoryState || undefined,
          });
        }
      }

      pageToken = response.data.nextPageToken || undefined;
    } while (pageToken);

    return spaces;
  }

  /**
   * Get the read state for a specific space
   * This tells us when the user last read messages in this space
   */
  async getSpaceReadState(spaceName: string): Promise<SpaceReadState> {
    // Extract space ID from space name (format: spaces/{spaceId})
    const spaceId = spaceName.split('/')[1];
    const readStateName = `users/me/spaces/${spaceId}/spaceReadState`;

    try {
      // Use the auth client to make a direct request
      const response = await this.auth.request<{ name?: string; lastReadTime?: string }>({
        url: `https://chat.googleapis.com/v1/${readStateName}`,
        method: 'GET',
      });

      return {
        name: response.data.name || undefined,
        lastReadTime: response.data.lastReadTime || undefined,
      };
    } catch (error: unknown) {
      // If read state doesn't exist, return empty (treat all as unread)
      const err = error as { code?: number; response?: { status?: number } };
      if (err.code === 404 || err.response?.status === 404) {
        return { lastReadTime: undefined };
      }
      throw error;
    }
  }

  /**
   * Get messages in a space created after a specific time
   */
  async getMessagesAfter(
    spaceName: string,
    afterTime: string
  ): Promise<Message[]> {
    const messages: Message[] = [];
    let pageToken: string | undefined;

    // Format the filter - createTime must be in RFC 3339 format
    const filter = `createTime > "${afterTime}"`;

    do {
      try {
        const response = await this.chat.spaces.messages.list({
          parent: spaceName,
          filter,
          pageSize: 100,
          pageToken,
          orderBy: 'createTime asc',
        });

        if (response.data.messages) {
          for (const msg of response.data.messages) {
            messages.push(this.mapMessage(msg));
          }
        }

        pageToken = response.data.nextPageToken || undefined;
      } catch (error: unknown) {
        const err = error as { code?: number; message?: string; response?: { status?: number } };
        // Handle permission errors gracefully (e.g., if space was deleted)
        if (err.code === 403 || err.code === 404 || err.response?.status === 403 || err.response?.status === 404) {
          console.warn(
            `Cannot access messages in ${spaceName}: ${err.message}`
          );
          return [];
        }
        throw error;
      }
    } while (pageToken);

    return messages;
  }

  /**
   * Get recent messages in a space (last N messages)
   */
  async getRecentMessages(
    spaceName: string,
    limit: number = 25
  ): Promise<Message[]> {
    try {
      const response = await this.chat.spaces.messages.list({
        parent: spaceName,
        pageSize: limit,
        orderBy: 'createTime desc',
      });

      return (response.data.messages || [])
        .map((msg) => this.mapMessage(msg))
        .reverse(); // Return in chronological order
    } catch (error: unknown) {
      const err = error as { code?: number; message?: string; response?: { status?: number } };
      if (err.code === 403 || err.code === 404 || err.response?.status === 403 || err.response?.status === 404) {
        console.warn(`Cannot access messages in ${spaceName}: ${err.message}`);
        return [];
      }
      throw error;
    }
  }

  /**
   * Map API response to our Message type
   */
  private mapMessage(msg: chat_v1.Schema$Message): Message {
    let sender: User | undefined;
    if (msg.sender) {
      sender = {
        name: msg.sender.name || undefined,
        displayName: msg.sender.displayName || undefined,
        domainId: msg.sender.domainId || undefined,
        type: msg.sender.type as User['type'],
        isAnonymous: msg.sender.isAnonymous || undefined,
      };
    }

    return {
      name: msg.name || undefined,
      sender,
      createTime: msg.createTime || undefined,
      lastUpdateTime: msg.lastUpdateTime || undefined,
      text: msg.text || undefined,
      formattedText: msg.formattedText || undefined,
      cards: msg.cards || undefined,
      annotations: msg.annotations || undefined,
      thread: msg.thread ? { name: msg.thread.name || undefined } : undefined,
      space: msg.space
        ? {
            name: msg.space.name || '',
            displayName: msg.space.displayName || undefined,
          }
        : undefined,
      argumentText: msg.argumentText || undefined,
      attachment: msg.attachment || undefined,
      threadReply: msg.threadReply || undefined,
      clientAssignedMessageId: msg.clientAssignedMessageId || undefined,
      emojiReactionSummaries: msg.emojiReactionSummaries || undefined,
      deletionMetadata: msg.deletionMetadata || undefined,
      quotedMessageMetadata: msg.quotedMessageMetadata || undefined,
      attachedGifs: msg.attachedGifs || undefined,
    };
  }

  /**
   * Get a friendly display name for a space
   */
  getSpaceDisplayName(space: Space): string {
    if (space.displayName) {
      return space.displayName;
    }

    // For DMs, we don't have the other person's name easily available
    if (space.type === 'DM' || space.spaceType === 'DIRECT_MESSAGE') {
      return 'Direct Message';
    }

    return 'Chat';
  }

  /**
   * Generate a URL to open a space in Google Chat
   */
  static getSpaceUrl(spaceName: string): string {
    const spaceId = spaceName.split('/')[1];
    return `https://chat.google.com/room/${spaceId}`;
  }

  /**
   * Check if a message is from the current user (to filter out own messages)
   */
  isOwnMessage(_message: Message): boolean {
    // The sender name format is "users/{userId}" or "users/all" for announcements
    // We can't easily check this without the user ID, but we can check display name
    // The polling service will need to handle this with additional context
    return false;
  }

  get email(): string {
    return this.accountEmail;
  }
}
