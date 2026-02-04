// State
let accounts = [];
let recentMessages = [];
let settings = null;
let pollStatus = null;

// DOM elements
const elements = {
  // Status
  pollStatusEl: document.getElementById('poll-status'),

  // Accounts
  accountsList: document.getElementById('accounts-list'),
  noAccounts: document.getElementById('no-accounts'),
  addAccountBtn: document.getElementById('add-account-btn'),

  // Messages
  messagesList: document.getElementById('messages-list'),
  noMessages: document.getElementById('no-messages'),

  // Header buttons
  refreshBtn: document.getElementById('refresh-btn'),
  settingsBtn: document.getElementById('settings-btn'),

  // Settings modal
  settingsModal: document.getElementById('settings-modal'),
  closeSettings: document.getElementById('close-settings'),
  saveSettings: document.getElementById('save-settings'),
  pollingInterval: document.getElementById('polling-interval'),
  showPreview: document.getElementById('show-preview'),
  playSound: document.getElementById('play-sound'),
  quietHoursEnabled: document.getElementById('quiet-hours-enabled'),
  quietHoursConfig: document.getElementById('quiet-hours-config'),
  quietStart: document.getElementById('quiet-start'),
  quietEnd: document.getElementById('quiet-end'),
};

/**
 * Initialize the app
 */
async function init() {
  console.log('ChatBeacon: Initializing...');

  // Check if chatBeacon API is available
  if (!window.chatBeacon) {
    console.error('ChatBeacon API not available - preload script may have failed');
    elements.pollStatusEl.textContent = 'Error: API not available';
    elements.pollStatusEl.className = 'status-text error';
    return;
  }

  try {
    // Load initial data
    await Promise.all([
      loadAccounts(),
      loadSettings(),
      loadPollStatus(),
    ]);

    // Set up event listeners
    setupEventListeners();

    // Listen for new messages
    window.chatBeacon.onNewMessage((messages) => {
      addMessages(messages);
    });

    // Start status polling
    setInterval(updatePollStatus, 5000);

    console.log('ChatBeacon: Initialized successfully');
  } catch (error) {
    console.error('ChatBeacon: Initialization failed', error);
    elements.pollStatusEl.textContent = 'Error: ' + error.message;
    elements.pollStatusEl.className = 'status-text error';
  }
}

/**
 * Set up event listeners
 */
function setupEventListeners() {
  // Add account
  elements.addAccountBtn.addEventListener('click', handleAddAccount);

  // Refresh
  elements.refreshBtn.addEventListener('click', handleRefresh);

  // Settings
  elements.settingsBtn.addEventListener('click', openSettings);
  elements.closeSettings.addEventListener('click', closeSettings);
  elements.saveSettings.addEventListener('click', saveSettings);

  // Quiet hours toggle
  elements.quietHoursEnabled.addEventListener('change', () => {
    elements.quietHoursConfig.style.display = elements.quietHoursEnabled.checked ? 'block' : 'none';
  });
}

/**
 * Load accounts from main process
 */
async function loadAccounts() {
  accounts = await window.chatBeacon.getAccounts();
  renderAccounts();
}

/**
 * Load settings from main process
 */
async function loadSettings() {
  settings = await window.chatBeacon.getSettings();
  updateSettingsUI();
}

/**
 * Load poll status from main process
 */
async function loadPollStatus() {
  pollStatus = await window.chatBeacon.getPollStatus();
  updateStatusBar();
}

/**
 * Update poll status periodically
 */
async function updatePollStatus() {
  await loadPollStatus();
}

/**
 * Render accounts list
 */
function renderAccounts() {
  if (accounts.length === 0) {
    elements.accountsList.innerHTML = '';
    elements.noAccounts.style.display = 'block';
    return;
  }

  elements.noAccounts.style.display = 'none';

  elements.accountsList.innerHTML = accounts.map((account) => {
    const status = pollStatus?.accountStatuses?.[account.accountId];
    const statusClass = status?.error ? 'error' : (status?.lastPollTime ? 'synced' : '');
    const statusText = status?.error
      ? 'Error: ' + status.error
      : (status?.lastPollTime
        ? 'Synced, ' + status.spacesCount + ' spaces'
        : 'Not synced');

    return `
      <div class="account-item" data-account-id="${account.accountId}">
        <div class="account-info">
          <span class="account-email">${escapeHtml(account.email)}</span>
          <span class="account-status ${statusClass}">${statusText}</span>
        </div>
        <button class="btn btn-danger btn-sm remove-account-btn" data-account-id="${account.accountId}">
          Remove
        </button>
      </div>
    `;
  }).join('');

  // Add click handlers for remove buttons
  document.querySelectorAll('.remove-account-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const accountId = e.target.dataset.accountId;
      if (accountId) handleRemoveAccount(accountId);
    });
  });
}

/**
 * Add new messages to the list
 */
function addMessages(messages) {
  recentMessages = [...messages, ...recentMessages].slice(0, 50); // Keep last 50
  renderMessages();
}

/**
 * Render messages list
 */
function renderMessages() {
  if (recentMessages.length === 0) {
    elements.messagesList.innerHTML = '';
    elements.noMessages.style.display = 'block';
    return;
  }

  elements.noMessages.style.display = 'none';

  elements.messagesList.innerHTML = recentMessages.map((msg) => `
    <div class="message-item" data-url="${escapeHtml(msg.spaceUrl)}">
      <div class="message-header">
        <span class="message-sender">${escapeHtml(msg.senderName)}</span>
        <span class="message-time">${formatTime(msg.createTime)}</span>
      </div>
      <div class="message-space">${escapeHtml(msg.spaceName)}</div>
      <div class="message-text">${escapeHtml(msg.text)}</div>
      <div class="message-account">${escapeHtml(msg.accountEmail)}</div>
    </div>
  `).join('');

  // Add click handlers to open messages
  document.querySelectorAll('.message-item').forEach((item) => {
    item.addEventListener('click', () => {
      const url = item.dataset.url;
      if (url) {
        window.open(url, '_blank');
      }
    });
  });
}

/**
 * Update status bar
 */
function updateStatusBar() {
  if (!pollStatus) {
    elements.pollStatusEl.textContent = 'Loading...';
    return;
  }

  if (pollStatus.isPolling) {
    elements.pollStatusEl.className = 'status-text polling';
    const lastPoll = pollStatus.lastPollTime
      ? 'Last poll: ' + formatTime(new Date(pollStatus.lastPollTime).toISOString())
      : 'Polling...';
    elements.pollStatusEl.textContent = lastPoll;
  } else {
    elements.pollStatusEl.className = 'status-text';
    elements.pollStatusEl.textContent = 'Polling paused';
  }
}

/**
 * Update settings UI with current values
 */
function updateSettingsUI() {
  if (!settings) return;

  elements.pollingInterval.value = String(settings.pollingIntervalMs);
  elements.showPreview.checked = settings.showMessagePreview;
  elements.playSound.checked = settings.playSound;
  elements.quietHoursEnabled.checked = settings.quietHoursEnabled;
  elements.quietStart.value = settings.quietHoursStart;
  elements.quietEnd.value = settings.quietHoursEnd;
  elements.quietHoursConfig.style.display = settings.quietHoursEnabled ? 'block' : 'none';
}

// Track if we're currently authenticating
let isAuthenticating = false;

/**
 * Handle add account button click
 */
async function handleAddAccount() {
  // If already authenticating, cancel it
  if (isAuthenticating) {
    await window.chatBeacon.cancelAuth();
    resetAddAccountButton();
    return;
  }

  isAuthenticating = true;
  elements.addAccountBtn.textContent = 'Cancel';
  elements.addAccountBtn.classList.add('btn-danger');
  elements.addAccountBtn.classList.remove('btn-primary');

  try {
    const result = await window.chatBeacon.addAccount();

    if (result.success) {
      await loadAccounts();
      // Start polling if this is the first account
      if (accounts.length === 1) {
        await window.chatBeacon.startPolling();
      }
    } else if (!result.error.includes('cancelled')) {
      alert('Failed to add account: ' + result.error);
    }
  } catch (error) {
    if (!error.message.includes('cancelled')) {
      alert('Error: ' + error.message);
    }
  } finally {
    resetAddAccountButton();
  }
}

/**
 * Reset the add account button to its default state
 */
function resetAddAccountButton() {
  isAuthenticating = false;
  elements.addAccountBtn.disabled = false;
  elements.addAccountBtn.textContent = 'Add Account';
  elements.addAccountBtn.classList.remove('btn-danger');
  elements.addAccountBtn.classList.add('btn-primary');
}

/**
 * Handle remove account button click
 */
async function handleRemoveAccount(accountId) {
  const account = accounts.find((a) => a.accountId === accountId);
  if (!account) return;

  if (!confirm('Remove account ' + account.email + '?')) {
    return;
  }

  try {
    const result = await window.chatBeacon.removeAccount(accountId);

    if (result.success) {
      await loadAccounts();
    } else {
      alert('Failed to remove account: ' + result.error);
    }
  } catch (error) {
    alert('Error: ' + error.message);
  }
}

/**
 * Handle refresh button click
 */
async function handleRefresh() {
  elements.refreshBtn.classList.add('spinning');
  elements.refreshBtn.disabled = true;

  try {
    await window.chatBeacon.forcePoll();
    await loadPollStatus();
  } finally {
    elements.refreshBtn.classList.remove('spinning');
    elements.refreshBtn.disabled = false;
  }
}

/**
 * Open settings modal
 */
function openSettings() {
  elements.settingsModal.style.display = 'flex';
}

/**
 * Close settings modal
 */
function closeSettings() {
  elements.settingsModal.style.display = 'none';
}

/**
 * Save settings
 */
async function saveSettings() {
  const newSettings = {
    pollingIntervalMs: parseInt(elements.pollingInterval.value, 10),
    showMessagePreview: elements.showPreview.checked,
    playSound: elements.playSound.checked,
    quietHoursEnabled: elements.quietHoursEnabled.checked,
    quietHoursStart: elements.quietStart.value,
    quietHoursEnd: elements.quietEnd.value,
  };

  try {
    const result = await window.chatBeacon.updateSettings(newSettings);
    if (result.success) {
      settings = result.settings;
      closeSettings();
    }
  } catch (error) {
    alert('Error saving settings: ' + error.message);
  }
}

/**
 * Format timestamp to relative time
 */
function formatTime(isoString) {
  const date = new Date(isoString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return diffMins + 'm ago';
  if (diffHours < 24) return diffHours + 'h ago';
  if (diffDays < 7) return diffDays + 'd ago';

  return date.toLocaleDateString();
}

/**
 * Escape HTML to prevent XSS
 */
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', init);
