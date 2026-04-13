# ApexSignal Backend — Deployment Guide
## Railway (free tier) + Vercel frontend

---

## STEP 1 — Get your free API keys (15 mins)

### Anthropic (AI features)
1. Go to https://console.anthropic.com
2. Sign up / log in → API Keys → Create Key
3. Copy the key (starts with sk-ant-...)

### Polygon.io (live stock prices)
1. Go to https://polygon.io → Sign up free
2. Dashboard → API Keys → copy your key
3. Free tier: 5 req/min, 15-min delayed prices (fine for sandbox)

### NewsAPI (news sentiment)
1. Go to https://newsapi.org → Get API Key (free)
2. Free tier: 100 requests/day (our cron uses ~15/day)
3. Copy your key

---

## STEP 2 — Deploy backend to Railway (10 mins)

1. Go to https://railway.app → Sign up with GitHub (free)

2. Push this backend folder to a GitHub repo:
   ```
   cd apexsignal-backend
   git init
   git add .
   git commit -m "Initial backend"
   gh repo create apexsignal-backend --public --push
   ```
   (or use GitHub Desktop if you prefer)

3. In Railway:
   - Click "New Project" → "Deploy from GitHub repo"
   - Select your apexsignal-backend repo
   - Railway auto-detects Node.js and deploys ✓

4. Add environment variables in Railway:
   - Go to your project → Variables tab
   - Add each variable from .env.example:
     ```
     ANTHROPIC_API_KEY     = sk-ant-your-key
     POLYGON_API_KEY       = your-polygon-key
     NEWS_API_KEY          = your-newsapi-key
     FRONTEND_URL          = https://your-app.vercel.app (add after step 3)
     NODE_ENV              = production
     PORT                  = 3001
     ```

5. Railway gives you a URL like: https://apexsignal-backend.up.railway.app
   - Test it: https://your-url.up.railway.app/api/health
   - Should return: {"status":"ok","timestamp":"..."}

---

## STEP 3 — Deploy frontend to Vercel (5 mins)

1. Go to https://vercel.com → Sign up with GitHub (free)

2. In your frontend code, update the API base URL.
   Create a file called `src/config.js`:
   ```js
   export const API_BASE = process.env.REACT_APP_API_URL
     || "https://your-backend.up.railway.app";
   ```

3. Update the frontend API calls to use your backend:
   Replace the direct Anthropic fetch calls with:
   ```js
   // Instead of: fetch("https://api.anthropic.com/v1/messages", ...)
   // Use:
   fetch(`${API_BASE}/api/chat`, {
     method: "POST",
     headers: { "Content-Type": "application/json" },
     body: JSON.stringify({ messages, system, max_tokens: 600 })
   })
   ```

4. Push frontend to GitHub, then in Vercel:
   - "New Project" → import your frontend repo
   - Add environment variable: REACT_APP_API_URL = https://your-railway-url.up.railway.app
   - Deploy ✓

5. Copy your Vercel URL back into Railway's FRONTEND_URL variable

---

## STEP 4 — Verify everything works

Hit these endpoints to confirm:

| Endpoint | Expected |
|----------|----------|
| /api/health | {"status":"ok"} |
| /api/prices | {"prices":{"PLTR":22.1,...}} |
| /api/signals | [{"ticker":"PLTR","score":89,...}] |
| /api/portfolio | {"cash":1000,"positions":[],...} |
| /api/sentiment | {"PLTR":{"score":88,...},...} |

---

## What runs automatically once live

| Job | Frequency | What it does |
|-----|-----------|--------------|
| Price scraper | Every 60s | Fetches live quotes from Polygon |
| Sentiment scraper | Every 15min | Scans news, scores each ticker |
| Signal scorer | Every hour | Recalculates all signal scores |
| Auto-trader | Every 4hrs (weekdays) | Evaluates signals, executes buys/sells |

The auto-trader will:
- BUY tickers scoring 75+ with available cash
- Trigger stop-loss at -12% automatically
- Trigger take-profit at +40% automatically
- Never allocate more than 15% per position
- Log every action with full reasoning

---

## Free tier limits (all generous for our use)

| Service | Free limit | Our usage |
|---------|-----------|-----------|
| Railway | $5/mo credit | ~$2-3/mo |
| Polygon.io | 5 req/min, delayed | 1 req/min |
| NewsAPI | 100 req/day | ~15 req/day |
| Anthropic | Pay per use | ~$0.01/day |
| Vercel | 100GB bandwidth | <1GB/mo |

Total estimated cost: **~$1-3/month** (just Anthropic API usage)

---

## Troubleshooting

**Railway not starting?**
- Check logs in Railway dashboard → Deployments → View Logs
- Most common: missing env variable

**Prices showing as simulated?**
- Check POLYGON_API_KEY is set correctly in Railway variables
- Test: curl https://your-url.up.railway.app/api/prices

**AI chat not working?**
- Check ANTHROPIC_API_KEY is valid
- Test: POST to /api/chat with {"messages":[{"role":"user","content":"hello"}]}

**CORS errors in browser?**
- Make sure FRONTEND_URL in Railway exactly matches your Vercel URL
- Include https:// prefix
