import {
  app,
  BrowserWindow,
  ipcMain,
  Tray,
  Menu,
  nativeImage,
  shell,
} from 'electron';
import * as path from 'path';
import { authenticateNewAccount, revokeAccount, cancelPendingAuth } from './auth';
import { getTokenStore } from './tokenStore';
import { getPollService } from './pollService';
import { NotificationService } from './notifications';
import { getSettingsStore } from './settingsStore';
import {
  IPC_CHANNELS,
  NewMessage,
  StoredAccount,
  NotificationPrefs,
  PollStatus,
} from '../shared/types';

// Keep references to prevent garbage collection
let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let notificationService: NotificationService | null = null;

// Track unread count for tray badge
let unreadCount = 0;

/**
 * Create the main application window
 */
function createWindow(): void {
  const settingsStore = getSettingsStore();
  const windowBounds = settingsStore.getWindowBounds();

  const preloadPath = path.join(__dirname, 'preload.js');
  console.log('Preload script path:', preloadPath);

  mainWindow = new BrowserWindow({
    width: windowBounds.width,
    height: windowBounds.height,
    x: windowBounds.x,
    y: windowBounds.y,
    minWidth: 350,
    minHeight: 400,
    title: 'ChatBeacon',
    show: !settingsStore.getGeneralSettings().startMinimized,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: preloadPath,
      sandbox: false, // Required for preload to work with contextBridge
    },
  });

  // Load the renderer
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  // Open dev tools in development (uncomment to debug)
  // mainWindow.webContents.openDevTools();

  // Save window position on close
  mainWindow.on('close', (event) => {
    if (mainWindow) {
      const bounds = mainWindow.getBounds();
      settingsStore.setWindowBounds(bounds);

      // Hide instead of close if tray is active
      if (tray && process.platform === 'darwin') {
        event.preventDefault();
        mainWindow.hide();
      }
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

/**
 * Create the system tray icon and menu
 */
function createTray(): void {
  // Create tray icon (use a placeholder for now)
  const iconPath = path.join(__dirname, '..', '..', 'build', 'tray-icon.png');
  let icon: Electron.NativeImage;

  try {
    icon = nativeImage.createFromPath(iconPath);
    if (icon.isEmpty()) {
      // Create a simple placeholder icon
      icon = nativeImage.createEmpty();
    }
  } catch {
    icon = nativeImage.createEmpty();
  }

  tray = new Tray(icon);
  tray.setToolTip('ChatBeacon');

  updateTrayMenu();

  // Show window on tray click (macOS behavior)
  tray.on('click', () => {
    if (mainWindow) {
      if (mainWindow.isVisible()) {
        mainWindow.focus();
      } else {
        mainWindow.show();
      }
    }
  });
}

/**
 * Update the tray context menu
 */
function updateTrayMenu(): void {
  if (!tray) return;

  const tokenStore = getTokenStore();
  const accounts = tokenStore.listAccounts();
  const pollService = getPollService();
  const status = pollService.getStatus();

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'ChatBeacon',
      enabled: false,
    },
    { type: 'separator' },
    {
      label: 'Open Window',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    {
      label: 'Open Google Chat',
      click: () => {
        shell.openExternal('https://chat.google.com');
      },
    },
    { type: 'separator' },
    {
      label: `Accounts (${accounts.length})`,
      enabled: false,
    },
    ...accounts.map((acc) => ({
      label: `  ${acc.email}`,
      enabled: false,
    })),
    { type: 'separator' },
    {
      label: status.isPolling ? 'Polling Active' : 'Polling Paused',
      enabled: false,
    },
    {
      label: 'Poll Now',
      click: async () => {
        await pollService.forcePoll();
      },
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);
}

/**
 * Update tray icon badge with unread count
 */
function updateTrayBadge(count: number): void {
  unreadCount = count;

  if (process.platform === 'darwin') {
    app.dock?.setBadge(count > 0 ? String(count) : '');
  }

  // Update tray tooltip
  if (tray) {
    tray.setToolTip(count > 0 ? `ChatBeacon (${count} unread)` : 'ChatBeacon');
  }
}

/**
 * Handle new messages from poll service
 */
function handleNewMessages(messages: NewMessage[]): void {
  if (!notificationService || messages.length === 0) return;

  // Show notifications
  if (messages.length <= 3) {
    // Show individual notifications
    for (const msg of messages) {
      notificationService.showMessageNotification(msg, () => {
        // On click, reduce unread count
        updateTrayBadge(Math.max(0, unreadCount - 1));
      });
    }
  } else {
    // Show batch notification
    notificationService.showBatchNotification(messages, () => {
      updateTrayBadge(0);
    });
  }

  // Update badge
  updateTrayBadge(unreadCount + messages.length);

  // Update tray menu with latest status
  updateTrayMenu();

  // Send to renderer if window is open
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(IPC_CHANNELS.NEW_MESSAGE, messages);
  }
}

/**
 * Set up IPC handlers for renderer communication
 */
function setupIpcHandlers(): void {
  const tokenStore = getTokenStore();
  const settingsStore = getSettingsStore();
  const pollService = getPollService();

  // Auth handlers
  ipcMain.handle(IPC_CHANNELS.ADD_ACCOUNT, async () => {
    try {
      const credentials = await authenticateNewAccount();
      // Restart polling to include new account
      pollService.forcePoll();
      updateTrayMenu();
      return { success: true, account: { email: credentials.email, accountId: credentials.accountId } };
    } catch (error) {
      const err = error as Error;
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('auth:cancel', () => {
    const cancelled = cancelPendingAuth();
    return { success: true, cancelled };
  });

  ipcMain.handle(
    IPC_CHANNELS.REMOVE_ACCOUNT,
    async (_event, accountId: string) => {
      try {
        await revokeAccount(accountId);
        pollService.resetAccountState(accountId);
        updateTrayMenu();
        return { success: true };
      } catch (error) {
        const err = error as Error;
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle(IPC_CHANNELS.GET_ACCOUNTS, (): StoredAccount[] => {
    return tokenStore.listAccounts();
  });

  // Polling handlers
  ipcMain.handle(IPC_CHANNELS.START_POLLING, () => {
    pollService.start();
    updateTrayMenu();
    return { success: true };
  });

  ipcMain.handle(IPC_CHANNELS.STOP_POLLING, () => {
    pollService.stop();
    updateTrayMenu();
    return { success: true };
  });

  ipcMain.handle(IPC_CHANNELS.POLL_STATUS, (): PollStatus => {
    return pollService.getStatus();
  });

  ipcMain.handle(IPC_CHANNELS.FORCE_POLL, async () => {
    const messages = await pollService.forcePoll();
    return { success: true, newMessages: messages.length };
  });

  // Settings handlers
  ipcMain.handle(IPC_CHANNELS.GET_SETTINGS, (): NotificationPrefs => {
    return settingsStore.getNotificationPrefs();
  });

  ipcMain.handle(
    IPC_CHANNELS.UPDATE_SETTINGS,
    (_event, settings: Partial<NotificationPrefs>) => {
      const updated = settingsStore.setNotificationPrefs(settings);

      // Update notification service
      if (notificationService) {
        notificationService.updatePrefs(updated);
      }

      // Update polling interval if changed
      if (settings.pollingIntervalMs) {
        pollService.setPollingInterval(settings.pollingIntervalMs);
      }

      return { success: true, settings: updated };
    }
  );

  // App handlers
  ipcMain.handle(IPC_CHANNELS.QUIT_APP, () => {
    app.quit();
  });

  ipcMain.handle(IPC_CHANNELS.SHOW_WINDOW, () => {
    mainWindow?.show();
    mainWindow?.focus();
  });

  ipcMain.handle(IPC_CHANNELS.HIDE_WINDOW, () => {
    mainWindow?.hide();
  });

  ipcMain.handle(IPC_CHANNELS.GET_APP_INFO, () => {
    return {
      version: app.getVersion(),
      name: app.getName(),
      platform: process.platform,
    };
  });
}

/**
 * Initialize the application
 */
async function initialize(): Promise<void> {
  // Initialize settings
  const settingsStore = getSettingsStore();
  const prefs = settingsStore.getNotificationPrefs();

  // Initialize notification service
  notificationService = new NotificationService(prefs);

  // Initialize poll service
  const pollService = getPollService(prefs.pollingIntervalMs);
  pollService.setMessageHandler(handleNewMessages);

  // Start polling if we have accounts
  const tokenStore = getTokenStore();
  if (tokenStore.listAccounts().length > 0) {
    pollService.start();
  }

  // Set up IPC handlers
  setupIpcHandlers();

  // Create window and tray
  createWindow();
  createTray();

  // Handle launch at login
  const generalSettings = settingsStore.getGeneralSettings();
  app.setLoginItemSettings({
    openAtLogin: generalSettings.launchAtLogin,
    openAsHidden: generalSettings.startMinimized,
  });
}

// App event handlers
app.whenReady().then(initialize);

app.on('window-all-closed', () => {
  // On macOS, keep app running in tray
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  // On macOS, re-create window when dock icon is clicked
  if (mainWindow === null) {
    createWindow();
  } else {
    mainWindow.show();
  }
});

app.on('before-quit', () => {
  // Clean up
  const pollService = getPollService();
  pollService.stop();

  if (notificationService) {
    notificationService.destroy();
  }
});

// Handle certificate errors (for development)
app.on(
  'certificate-error',
  (event, _webContents, _url, _error, _certificate, callback) => {
    // In development, you might want to ignore certificate errors
    // In production, this should be removed
    if (process.env.NODE_ENV === 'development') {
      event.preventDefault();
      callback(true);
    } else {
      callback(false);
    }
  }
);
