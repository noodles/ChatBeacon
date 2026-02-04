import { OAuth2Client, Credentials } from 'google-auth-library';
import { shell } from 'electron';
import * as http from 'http';
import * as url from 'url';
import * as fs from 'fs';
import * as path from 'path';
import { app } from 'electron';
import { AccountCredentials } from '../shared/types';
import { getTokenStore } from './tokenStore';

// OAuth scopes for Google Chat API
const SCOPES = [
  'https://www.googleapis.com/auth/chat.spaces.readonly',
  'https://www.googleapis.com/auth/chat.messages.readonly',
  'https://www.googleapis.com/auth/chat.users.readstate.readonly',
  'https://www.googleapis.com/auth/userinfo.email', // To get user's email
];

const REDIRECT_PORT = 8085;
const REDIRECT_URI = `http://localhost:${REDIRECT_PORT}/oauth2callback`;

// Track pending authentication for cancellation
let pendingAuthServer: http.Server | null = null;
let pendingAuthReject: ((reason: Error) => void) | null = null;

/**
 * Cancel any pending authentication
 */
export function cancelPendingAuth(): boolean {
  if (pendingAuthServer) {
    pendingAuthServer.close();
    pendingAuthServer = null;
    if (pendingAuthReject) {
      pendingAuthReject(new Error('Authentication cancelled by user'));
      pendingAuthReject = null;
    }
    console.log('Pending authentication cancelled');
    return true;
  }
  return false;
}

interface ClientSecretFile {
  installed: {
    client_id: string;
    client_secret: string;
    redirect_uris: string[];
  };
}

/**
 * Load OAuth client credentials from the client_secret.json file
 */
function loadClientCredentials(): { clientId: string; clientSecret: string } {
  // Check multiple locations for the credentials file
  const possiblePaths = [
    path.join(app.getAppPath(), 'credentials', 'client_secret.json'),
    path.join(process.resourcesPath || '', 'credentials', 'client_secret.json'),
    path.join(__dirname, '..', '..', 'credentials', 'client_secret.json'),
  ];

  for (const credPath of possiblePaths) {
    if (fs.existsSync(credPath)) {
      const content = fs.readFileSync(credPath, 'utf-8');
      const parsed: ClientSecretFile = JSON.parse(content);
      return {
        clientId: parsed.installed.client_id,
        clientSecret: parsed.installed.client_secret,
      };
    }
  }

  throw new Error(
    'client_secret.json not found. Please download OAuth credentials from Google Cloud Console ' +
      'and place them in the credentials/ folder.'
  );
}

/**
 * Create a new OAuth2 client
 */
export function createOAuth2Client(): OAuth2Client {
  const { clientId, clientSecret } = loadClientCredentials();
  return new OAuth2Client(clientId, clientSecret, REDIRECT_URI);
}

/**
 * Start local HTTP server to receive OAuth callback
 */
function startCallbackServer(): Promise<{ code: string; server: http.Server }> {
  // Cancel any existing pending auth
  cancelPendingAuth();

  return new Promise((resolve, reject) => {
    // Store reject for cancellation
    pendingAuthReject = reject;

    const server = http.createServer((req, res) => {
      const parsedUrl = url.parse(req.url || '', true);

      if (parsedUrl.pathname === '/oauth2callback') {
        const code = parsedUrl.query.code as string;
        const error = parsedUrl.query.error as string;

        // Clear pending state
        pendingAuthServer = null;
        pendingAuthReject = null;

        if (error) {
          res.writeHead(400, { 'Content-Type': 'text/html' });
          res.end(`
            <html>
              <body style="font-family: system-ui; padding: 40px; text-align: center;">
                <h1>Authentication Failed</h1>
                <p>Error: ${error}</p>
                <p>You can close this window.</p>
              </body>
            </html>
          `);
          reject(new Error(`OAuth error: ${error}`));
          return;
        }

        if (code) {
          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end(`
            <html>
              <body style="font-family: system-ui; padding: 40px; text-align: center;">
                <h1>Authentication Successful!</h1>
                <p>You can close this window and return to ChatBeacon.</p>
                <script>window.close();</script>
              </body>
            </html>
          `);
          resolve({ code, server });
        }
      }
    });

    // Store server for cancellation
    pendingAuthServer = server;

    server.listen(REDIRECT_PORT, 'localhost', () => {
      console.log(`OAuth callback server listening on port ${REDIRECT_PORT}`);
    });

    server.on('error', (err) => {
      pendingAuthServer = null;
      pendingAuthReject = null;
      reject(new Error(`Failed to start callback server: ${err.message}`));
    });

    // Timeout after 2 minutes
    setTimeout(() => {
      if (pendingAuthServer === server) {
        pendingAuthServer = null;
        pendingAuthReject = null;
        server.close();
        reject(new Error('Authentication timed out. Please try again.'));
      }
    }, 2 * 60 * 1000);
  });
}

/**
 * Get user's email from the ID token or userinfo endpoint
 */
async function getUserEmail(client: OAuth2Client): Promise<string> {
  const tokenInfo = client.credentials;

  // Try to get email from ID token if present
  if (tokenInfo.id_token) {
    const ticket = await client.verifyIdToken({
      idToken: tokenInfo.id_token,
    });
    const payload = ticket.getPayload();
    if (payload?.email) {
      return payload.email;
    }
  }

  // Fall back to userinfo endpoint
  const response = await client.request<{ email: string }>({
    url: 'https://www.googleapis.com/oauth2/v2/userinfo',
  });

  return response.data.email;
}

/**
 * Authenticate a new Google account via OAuth flow
 * Opens browser for user consent, receives callback, and stores credentials
 */
export async function authenticateNewAccount(): Promise<AccountCredentials> {
  const client = createOAuth2Client();
  const tokenStore = getTokenStore();

  // Generate authorization URL
  const authUrl = client.generateAuthUrl({
    access_type: 'offline',
    scope: SCOPES,
    prompt: 'consent', // Force consent to ensure we get refresh token
    include_granted_scopes: true,
  });

  // Start callback server before opening browser
  const callbackPromise = startCallbackServer();

  // Open authorization URL in default browser
  await shell.openExternal(authUrl);

  // Wait for callback with authorization code
  const { code, server } = await callbackPromise;

  try {
    // Exchange code for tokens
    const { tokens } = await client.getToken(code);
    client.setCredentials(tokens);

    // Get user's email
    const email = await getUserEmail(client);

    // Check if account already exists
    if (tokenStore.hasEmail(email)) {
      throw new Error(`Account ${email} is already connected.`);
    }

    // Calculate expiry time
    const expiresAt = tokens.expiry_date || Date.now() + 3600 * 1000;

    // Create account credentials
    const accountId = tokenStore.generateAccountId();
    const credentials: AccountCredentials = {
      accountId,
      email,
      accessToken: tokens.access_token!,
      refreshToken: tokens.refresh_token!,
      expiresAt,
    };

    // Save to secure storage
    tokenStore.saveAccount(credentials);

    console.log(`Successfully authenticated account: ${email}`);
    return credentials;
  } finally {
    // Always close the server
    server.close();
  }
}

/**
 * Refresh access token for an account
 */
export async function refreshAccessToken(
  accountId: string
): Promise<Credentials> {
  const tokenStore = getTokenStore();
  const credentials = tokenStore.getAccount(accountId);

  if (!credentials) {
    throw new Error(`Account ${accountId} not found`);
  }

  const client = createOAuth2Client();
  client.setCredentials({
    refresh_token: credentials.refreshToken,
  });

  const { credentials: newTokens } = await client.refreshAccessToken();

  // Update stored tokens
  const expiresAt = newTokens.expiry_date || Date.now() + 3600 * 1000;
  tokenStore.updateTokens(
    accountId,
    newTokens.access_token!,
    expiresAt,
    newTokens.refresh_token || undefined
  );

  return newTokens;
}

/**
 * Get an authenticated OAuth2 client for an account
 * Automatically refreshes token if expired
 */
export async function getAuthenticatedClient(
  accountId: string
): Promise<OAuth2Client> {
  const tokenStore = getTokenStore();
  let credentials = tokenStore.getAccount(accountId);

  if (!credentials) {
    throw new Error(`Account ${accountId} not found`);
  }

  const client = createOAuth2Client();

  // Check if token is expired or about to expire (within 5 minutes)
  const isExpired = credentials.expiresAt < Date.now() + 5 * 60 * 1000;

  if (isExpired) {
    console.log(`Token expired for ${credentials.email}, refreshing...`);
    const newTokens = await refreshAccessToken(accountId);
    credentials = tokenStore.getAccount(accountId)!;
    client.setCredentials(newTokens);
  } else {
    client.setCredentials({
      access_token: credentials.accessToken,
      refresh_token: credentials.refreshToken,
      expiry_date: credentials.expiresAt,
    });
  }

  return client;
}

/**
 * Revoke access for an account and remove from storage
 */
export async function revokeAccount(accountId: string): Promise<void> {
  const tokenStore = getTokenStore();
  const credentials = tokenStore.getAccount(accountId);

  if (credentials) {
    try {
      const client = createOAuth2Client();
      await client.revokeToken(credentials.accessToken);
    } catch (error) {
      // Token might already be invalid, that's okay
      console.warn('Failed to revoke token (may already be invalid):', error);
    }
  }

  tokenStore.removeAccount(accountId);
}
