# Options Terminal — Schwab / ThinkorSwim

A local dashboard that connects to your Schwab (ThinkorSwim) account and displays all your options positions sorted by expiration date.

---

## Quick Start (Mac)

Open **Terminal** and run these commands one at a time:

```bash
# 1. Navigate to the project folder (adjust path to wherever you saved it)
cd schwab-options-terminal

# 2. Install dependencies
npm install

# 3. Start the dev server
npm run dev
```

That's it. Your browser will open to **http://localhost:3000** with the dashboard running.

Click **"Load Demo"** to see it working with sample data right away.

---

## Connecting Your Real Schwab Account

### One-time setup (takes ~5 minutes + a few days for Schwab approval)

1. Go to **https://developer.schwab.com** and create a developer account
2. Click **Dashboard → Create App**
3. Select **"Accounts and Trading Production"**
4. Set Callback URL to: `https://127.0.0.1:8182`
5. Wait for app status to say **"Ready for use"** (can take 1-3 days)
6. Note your **App Key** (Client ID) and **App Secret**

### Each session

1. Enter your App Key and Secret in the dashboard
2. Click **"Open Schwab Authorization"** — logs you in at Schwab
3. After login, Schwab redirects to your callback URL with a code in the URL
4. Use that code to get an access token (see below)
5. Paste the access token into the dashboard and click **"Fetch Options"**

### Getting an access token (terminal shortcut)

After Schwab redirects you, copy the **entire URL** from your browser. Then run:

```bash
# Replace the values below with your own
APP_KEY="your_app_key"
APP_SECRET="your_app_secret"
REDIRECT_URL="the_full_url_schwab_redirected_you_to"

# Extract the auth code from the URL
AUTH_CODE=$(echo "$REDIRECT_URL" | sed -n 's/.*code=\([^&]*\).*/\1/p')

# Exchange it for tokens
curl -s -X POST https://api.schwabapi.com/v1/oauth/token \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -u "$APP_KEY:$APP_SECRET" \
  -d "grant_type=authorization_code&code=$AUTH_CODE&redirect_uri=https://127.0.0.1:8182" \
  | python3 -m json.tool
```

This prints your `access_token` (valid 30 min) and `refresh_token` (valid 7 days). Paste the access token into the dashboard.

---

## Project Structure

```
schwab-options-terminal/
├── index.html          # Entry HTML
├── package.json        # Dependencies
├── vite.config.js      # Vite dev server config
├── src/
│   ├── main.jsx        # React mount
│   └── App.jsx         # The full dashboard component
└── README.md
```

## Tech Stack

- **React 18** — UI
- **Vite** — Dev server & bundler
- **Schwab Trader API** — Account positions data
