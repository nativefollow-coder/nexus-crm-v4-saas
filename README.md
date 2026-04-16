# NEXUS CRM v4 — Multiverse Task Engine SaaS

> Frontend futurista + backend Supabase + monetização integrada

---

## Estrutura de Arquivos

```
nexus-saas/
├── public/                  # Arquivos estáticos servidos pelo Express
│   ├── index.html           # SPA shell (auth + dashboard)
│   ├── css/
│   │   ├── themes.css       # CSS variables + color/visual themes
│   │   ├── animations.css   # Keyframes (GPU-optimized)
│   │   ├── layout.css       # Reset, sidebar, topbar, responsivo
│   │   ├── components.css   # Cards, modals, auth, toasts
│   │   └── settings.css     # Painel de configurações
│   ├── js/
│   │   ├── supabase-client.js  # Singleton Supabase JS client
│   │   ├── auth.js             # Login, signup, session, warp effect
│   │   └── app.js              # Lógica principal + CRUD + state
│   └── sw/
│       └── service-worker.js   # Cache offline-first
├── server/
│   ├── index.js             # Express server (estático + API)
│   └── schema.sql           # Schema SQL completo para Supabase
├── .env.example             # Template de variáveis de ambiente
└── package.json
```

---

## Setup em 5 Passos

### 1. Supabase — Banco de Dados

1. Crie um projeto em [supabase.com](https://supabase.com)
2. Abra **SQL Editor** e execute o conteúdo de `server/schema.sql`
3. Copie sua **Project URL** e **anon key** em Settings → API

### 2. Configurar Credenciais

```bash
# Copie o template
cp .env.example .env

# Edite .env com suas credenciais Supabase
SUPABASE_URL=https://seu-projeto.supabase.co
SUPABASE_ANON_KEY=sua-anon-key
SUPABASE_SERVICE_ROLE_KEY=sua-service-key
```

Também edite `public/js/supabase-client.js`:
```js
const SUPABASE_URL      = 'https://seu-projeto.supabase.co';
const SUPABASE_ANON_KEY = 'sua-anon-key';
```

### 3. Instalar e Rodar

```bash
npm install
npm run dev        # desenvolvimento com nodemon
npm start          # produção
```

Acesse: `http://localhost:3000`

### 4. Primeiro Uso

- Cadastre uma conta (o banco criará automaticamente 3 listas padrão)
- Na primeira vez, você verá o **efeito Warp Speed** ao entrar
- Suas preferências (tema, visual, densidade) são salvas no banco

---

## Features Implementadas

### Auth & SaaS
- ✅ Login / Cadastro com Supabase Auth
- ✅ Transição suave auth → dashboard (animação de colapso)
- ✅ Onboarding com efeito Warp Speed nas estrelas
- ✅ Sessão persistida entre recargas

### Tarefas
- ✅ CRUD completo com persistência Supabase
- ✅ Atualização otimista (UI instantânea, rollback em erro)
- ✅ Animação taskAbsorb ao deletar (buraco negro)
- ✅ Filtros por status, prioridade e busca textual

### Personalização
- ✅ 6 temas de cor (CSS variables)
- ✅ 5 temas visuais (Galaxy, Ocean, Professional, Neon, Abstract)
- ✅ Neon e Abstract bloqueados para plano Free
- ✅ Sliders de Glow, Blur, Transparência, Velocidade
- ✅ Densidade (Compacto / Confortável / Espaçoso)
- ✅ Todas as preferências salvas no banco (multi-device)

### Monetização
- ✅ Gating de temas premium por plano (free/pro)
- ✅ Modal de upgrade Cyberpunk com preview dos temas
- ✅ Endpoint `/api/webhooks/upgrade` pronto para Stripe

### Offline
- ✅ Service Worker com cache-first para assets
- ✅ Network-first para APIs Supabase
- ✅ Fila de pending mutations (sincroniza ao voltar online)
- ✅ Banner de status offline

### UX
- ✅ Responsivo: sidebar vira menu hambúrguer em < 768px
- ✅ Toast notifications (success / error / warning / offline)
- ✅ Indicador de sincronização
- ✅ Renomear dimensões inline

---

## Segurança (RLS)

O schema SQL configura **Row Level Security** no Supabase:
- Cada usuário só lê/escreve seus próprios dados
- `auth.uid()` é verificado em cada query
- A service role key **nunca é exposta ao cliente**

---

## Monetização com Stripe

Para ativar pagamentos:
1. Configure Stripe Checkout no seu backend
2. No webhook de pagamento confirmado, chame:

```bash
POST /api/webhooks/upgrade
{ "userId": "uuid", "plan": "pro" }
```

O endpoint atualiza a coluna `plan` no banco e o frontend
detecta automaticamente na próxima sessão.

---

## Deploy (Sugestão)

**Railway / Render / Fly.io:**
```bash
# Defina as variáveis de ambiente no painel do provedor
# e faça o deploy normalmente com npm start
```

**Vercel (serverless):**
- Mova a lógica do Express para `/api/` functions
- Assets estáticos servidos automaticamente

---

## Tecnologias

| Camada     | Tech                    |
|------------|-------------------------|
| Frontend   | HTML + CSS + Vanilla JS (ES Modules) |
| Backend    | Node.js + Express       |
| Banco      | Supabase (PostgreSQL)   |
| Auth       | Supabase Auth           |
| Cache      | Service Worker (Cache API) |
| Fontes     | Orbitron + Syne (Google Fonts) |
