# ChatBeacon

Cross-platform desktop notification client for Google Chat. Aggregates notifications from multiple Google Workspace accounts.

## Features

- **Multi-account support**: Connect multiple Google accounts and receive notifications from all of them
- **Native notifications**: Uses your OS's native notification system
- **Polling-based**: Checks for new messages every 30-60 seconds (configurable)
- **Privacy-focused**: All data stays local, no third-party servers
- **Secure**: Tokens stored in your OS keychain (macOS Keychain, Windows DPAPI, Linux libsecret)

## Prerequisites

### Google Cloud Setup

Before running the app, you need to set up Google Cloud OAuth credentials:

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project or select an existing one
3. Enable the **Google Chat API**:
   - Go to **APIs & Services > Library**
   - Search for "Google Chat API" and enable it
4. **Configure the Chat API** (required even for user auth):
   - Go to **APIs & Services > Enabled APIs & services**
   - Click on **Google Chat API**
   - Go to the **Configuration** tab
   - Fill in the required fields:
     - **App name**: ChatBeacon
     - **Avatar URL**: (optional) any image URL or leave blank
     - **Description**: Desktop notification client
     - **Interactive features**: Disable all (uncheck everything)
     - **Visibility**: Select "Make this Chat app available to specific people and groups in [your domain]" or keep it private for testing
   - Click **Save**
5. Go to **APIs & Services > OAuth consent screen**
   - Select "External" user type (or "Internal" if using Workspace)
   - Fill in app name, support email, and developer contact
   - Add scopes:
     - `https://www.googleapis.com/auth/chat.spaces.readonly`
     - `https://www.googleapis.com/auth/chat.messages.readonly`
     - `https://www.googleapis.com/auth/chat.users.readstate.readonly`
     - `https://www.googleapis.com/auth/userinfo.email`
   - Add your Google accounts as **test users**
   - Keep in "Testing" mode (no verification needed for personal use)
6. Go to **APIs & Services > Credentials**
   - Click "Create Credentials" > "OAuth client ID"
   - Application type: "Desktop app"
   - Download the JSON file
7. Save the downloaded file as `credentials/client_secret.json` in this project

## Installation

```bash
# Install dependencies
pnpm install

# Build the TypeScript
pnpm build

# Run the app
pnpm start
```

## Development

```bash
# Run in development mode with auto-reload
pnpm dev
```

## Building for Distribution

```bash
# Build for current platform
pnpm dist

# Build for specific platforms
pnpm dist:mac
pnpm dist:win
pnpm dist:linux
```

Built packages will be in the `release/` directory.

## Configuration

Settings are stored locally and include:

- **Polling interval**: How often to check for new messages (15s - 5min)
- **Notification preferences**: Sound, message preview, quiet hours
- **Muted spaces/accounts**: Silence specific conversations

## How It Works

1. **Authentication**: Uses OAuth 2.0 to get read-only access to your Google Chat
2. **Polling**: Periodically calls the Chat API to check for new messages
3. **Detection**: Compares message timestamps against your last read time
4. **Notification**: Shows native OS notifications for unread messages
5. **Click to open**: Clicking a notification opens Google Chat in your browser

## Security & Privacy

- **Read-only access**: The app only requests permission to read messages, not send
- **No server**: All API calls go directly from your computer to Google
- **Secure storage**: OAuth tokens are encrypted using your OS keychain
- **Local data**: Message content is only used for notifications, not stored long-term

## Troubleshooting

### "client_secret.json not found"
Download OAuth credentials from Google Cloud Console and save to `credentials/client_secret.json`

### "Google Chat app not found"
You need to configure the Chat API in Google Cloud Console:
1. Go to **APIs & Services > Enabled APIs & services**
2. Click on **Google Chat API**
3. Go to the **Configuration** tab and fill in the required fields (see setup instructions above)

### "Access blocked: This app's request is invalid"
Make sure your Google account is added as a test user in the OAuth consent screen

### Notifications not appearing
- Check that notifications are enabled in your OS settings
- Verify the app has notification permissions
- Check quiet hours settings

## License

MIT
