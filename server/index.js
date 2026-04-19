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
const Stripe     = require('stripe');   // <-- NOVO

const app  = express();
const PORT = process.env.PORT || 3000;

// ── Supabase Admin Client (server-side only) ────────────────
const supabaseAdmin = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { autoRefreshToken: false, persistSession: false } }
);

// ── Stripe Client ───────────────────────────────────────────
const stripeSecretKey = process.env.STRIPE_SECRET_KEY;
if (!stripeSecretKey) {
  console.error('❌ STRIPE_SECRET_KEY não definida no ambiente.');
  process.exit(1);
}
const stripe = Stripe(stripeSecretKey);

// ── Middleware ──────────────────────────────────────────────
app.use(compression());
app.use(helmet({
  contentSecurityPolicy: false
}));
app.use(cors());
// Configuração especial do express.json para preservar rawBody (necessário para webhook do Stripe)
app.use(express.json({
  limit: '10kb',
  verify: (req, res, buf) => {
    if (req.originalUrl === '/api/webhooks/stripe') {
      req.rawBody = buf.toString();
    }
  }
}));
app.use(express.urlencoded({ extended: true }));
app.use(cors({ origin: process.env.NODE_ENV === 'production' ? process.env.APP_URL : '*' }));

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

// ============================================================
// ENDPOINT PARA LOG DE ERROS DO FRONTEND
// ============================================================
app.post('/api/log-error', async (req, res) => {
  const { errorType, message, stack, context } = req.body;

  try {
    await supabaseAdmin.from('error_logs').insert({
      user_id: null,
      source: 'frontend',
      error_type: errorType || 'Unknown',
      message: message || 'No message',
      stack_trace: stack || null,
      context: context || {}
    });
    res.status(204).send();
  } catch (err) {
    console.error('Falha ao logar erro no Supabase:', err);
    res.status(500).json({ error: 'Falha ao registrar erro' });
  }
});

// ============================================================
// 🆕 ENDPOINT DE CHECKOUT DO STRIPE
// Cria uma sessão de pagamento e retorna a URL
// ============================================================
app.post('/api/create-checkout-session', async (req, res) => {
  try {
    const { priceId, successUrl, cancelUrl, userId } = req.body;

    if (!priceId || !successUrl || !cancelUrl || !userId) {
      return res.status(400).json({ error: 'Parâmetros obrigatórios ausentes.' });
    }

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      line_items: [{
        price: priceId,
        quantity: 1,
      }],
      mode: 'subscription', // ou 'payment' para compra única
      success_url: successUrl,
      cancel_url: cancelUrl,
      client_reference_id: userId,
      metadata: { userId },
    });

    res.json({ url: session.url });
  } catch (error) {
    console.error('Erro ao criar sessão de checkout:', error);
    res.status(500).json({ error: 'Falha ao iniciar checkout.' });
  }
});

// ============================================================
// 🆕 WEBHOOK DO STRIPE
// Recebe eventos do Stripe e atualiza o plano do usuário
// ============================================================
app.post('/api/webhooks/stripe', async (req, res) => {
  const sig = req.headers['stripe-signature'];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!webhookSecret) {
    console.error('❌ STRIPE_WEBHOOK_SECRET não configurada.');
    return res.status(400).send('Webhook secret não configurado.');
  }

  let event;
  try {
    event = stripe.webhooks.constructEvent(req.rawBody, sig, webhookSecret);
  } catch (err) {
    console.error(`❌ Falha na verificação do webhook: ${err.message}`);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  // Processar evento de checkout concluído
  if (event.type === 'checkout.session.completed') {
    const session = event.data.object;
    const userId = session.client_reference_id || session.metadata?.userId;

    if (!userId) {
      console.error('❌ userId não encontrado na sessão do Stripe.');
      return res.status(400).send('userId ausente.');
    }

    console.log(`✅ Pagamento confirmado para o usuário ${userId}`);

    // Atualizar plano para 'pro' usando supabaseAdmin (ignora RLS)
    const { error } = await supabaseAdmin
      .from('profiles')
      .update({
        plan: 'pro',
        plan_expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) // +30 dias
      })
      .eq('id', userId);

    if (error) {
      console.error('❌ Erro ao atualizar plano no Supabase:', error);
      return res.status(500).send('Erro ao atualizar banco de dados.');
    }

    console.log(`✅ Plano do usuário ${userId} atualizado para PRO.`);
  }

  res.json({ received: true });
});

// ── API: Plan Upgrade Webhook (mantido para compatibilidade) ─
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
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// ============================================================
// MIDDLEWARE DE TRATAMENTO DE ERROS DO BACKEND
// ============================================================
app.use((err, req, res, next) => {
  console.error('Erro no servidor:', err);

  supabaseAdmin.from('error_logs').insert({
    source: 'backend',
    error_type: err.name || 'ServerError',
    message: err.message,
    stack_trace: err.stack,
    context: { url: req.originalUrl, method: req.method }
  }).catch(e => console.error('Falha crítica ao logar erro:', e));

  res.status(500).json({ error: 'Erro interno do servidor' });
});

// ── Start ───────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n🌌 NEXUS CRM v4 running on http://localhost:${PORT}`);
  console.log(`   Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log(`   Supabase: ${process.env.SUPABASE_URL ? '✓ Connected' : '✗ NOT CONFIGURED'}`);
  console.log(`   Stripe: ${stripeSecretKey ? '✓ Ready' : '✗ NOT CONFIGURED'}\n`);
});