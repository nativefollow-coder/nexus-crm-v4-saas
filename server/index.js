/**
 * NEXUS CRM v4 — Express Server
 * Serves the SPA and proxies Supabase for server-side ops.
 * Most data ops use the Supabase JS client directly from the
 * browser (RLS enforced), so this server stays lean.
 */

require('dotenv').config();

const express    = require('express');
const helmet     = require('helmet');
const cors       = require('cors');
const compression = require('compression');
const rateLimit  = require('express-rate-limit');
const path       = require('path');
const { createClient } = require('@supabase/supabase-js');

const app  = express();
const PORT = process.env.PORT || 3000;

// ── Supabase Admin Client (server-side only) ────────────────
const supabaseAdmin = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { autoRefreshToken: false, persistSession: false } }
);

// ── Middleware ──────────────────────────────────────────────
app.use(compression());
app.use(helmet({
  contentSecurityPolicy: false
}));
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cors({ origin: process.env.NODE_ENV === 'production' ? process.env.APP_URL : '*' }));
app.use(express.json({ limit: '10kb' }));

// ── Rate Limiting ───────────────────────────────────────────
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Slow down, space traveler.' }
});
app.use('/api/', apiLimiter);

// ── Static Files ────────────────────────────────────────────
app.use(express.static(path.join(__dirname, '../public'), {
  maxAge: process.env.NODE_ENV === 'production' ? '1d' : 0,
  etag: true
}));

// ── API: Plan Upgrade Webhook (Stripe, etc.) ────────────────
// In production: validate Stripe signature here
app.post('/api/webhooks/upgrade', async (req, res) => {
  const { userId, plan } = req.body;
  if (!userId || !plan) return res.status(400).json({ error: 'Missing fields' });

  const { error } = await supabaseAdmin
    .from('profiles')
    .update({ plan, plan_expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) })
    .eq('id', userId);

  if (error) return res.status(500).json({ error: error.message });
  res.json({ ok: true });
});

// ── API: Health Check ───────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({
    status: 'operational',
    version: '4.0.0',
    timestamp: new Date().toISOString()
  });
});

// ── SPA Fallback ────────────────────────────────────────────
// All non-API routes serve index.html (client-side routing)
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// ── Start ───────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n🌌 NEXUS CRM v4 running on http://localhost:${PORT}`);
  console.log(`   Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log(`   Supabase: ${process.env.SUPABASE_URL ? '✓ Connected' : '✗ NOT CONFIGURED'}\n`);
});
