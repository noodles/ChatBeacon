import { contextBridge, ipcRenderer } from 'electron';

// IPC channel names (inlined to avoid import issues)
const IPC_CHANNELS = {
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

console.log('ChatBeacon preload script loading...');

/**
 * Expose safe IPC methods to the renderer process
 */
contextBridge.exposeInMainWorld('chatBeacon', {
  // Auth
  addAccount: () =>
    ipcRenderer.invoke(IPC_CHANNELS.ADD_ACCOUNT),

  cancelAuth: () =>
    ipcRenderer.invoke('auth:cancel'),

  removeAccount: (accountId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.REMOVE_ACCOUNT, accountId),

  getAccounts: () =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_ACCOUNTS),

  // Polling
  startPolling: () =>
    ipcRenderer.invoke(IPC_CHANNELS.START_POLLING),

  stopPolling: () =>
    ipcRenderer.invoke(IPC_CHANNELS.STOP_POLLING),

  getPollStatus: () =>
    ipcRenderer.invoke(IPC_CHANNELS.POLL_STATUS),

  forcePoll: () =>
    ipcRenderer.invoke(IPC_CHANNELS.FORCE_POLL),

  // Settings
  getSettings: () =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_SETTINGS),

  updateSettings: (settings: Record<string, unknown>) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_SETTINGS, settings),

  // App
  quitApp: () =>
    ipcRenderer.invoke(IPC_CHANNELS.QUIT_APP),

  showWindow: () =>
    ipcRenderer.invoke(IPC_CHANNELS.SHOW_WINDOW),

  hideWindow: () =>
    ipcRenderer.invoke(IPC_CHANNELS.HIDE_WINDOW),

  getAppInfo: () =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_APP_INFO),

  // Events
  onNewMessage: (callback: (messages: unknown[]) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, messages: unknown[]) => callback(messages);
    ipcRenderer.on(IPC_CHANNELS.NEW_MESSAGE, handler);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.NEW_MESSAGE, handler);
  },
});

console.log('ChatBeacon preload script loaded successfully');
