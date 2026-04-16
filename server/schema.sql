-- ============================================================
-- NEXUS CRM v4 — Supabase SQL Schema
-- Run this in your Supabase SQL Editor
-- ============================================================

-- ── EXTENSIONS ──────────────────────────────────────────────
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ── PROFILES TABLE ──────────────────────────────────────────
-- Extends the built-in auth.users table with app-specific data
CREATE TABLE IF NOT EXISTS public.profiles (
  id            UUID        PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email         TEXT        NOT NULL,
  display_name  TEXT,
  avatar_url    TEXT,

  -- Subscription tiers: 'free' | 'pro' | 'enterprise'
  plan          TEXT        NOT NULL DEFAULT 'free' CHECK (plan IN ('free','pro','enterprise')),
  plan_expires_at TIMESTAMPTZ,

  -- Persisted UI preferences (JSON blob)
  preferences   JSONB       NOT NULL DEFAULT '{
    "theme": "",
    "visualTheme": "galaxy",
    "density": "comfortable",
    "animations": "full",
    "glow": 70,
    "blur": 24,
    "transparency": 3.5,
    "speed": 250,
    "blackhole": true,
    "stars": true
  }'::jsonb,

  is_onboarded  BOOLEAN     NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── LISTS TABLE ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.lists (
  id         UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id    UUID        NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name       TEXT        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 48),
  color      TEXT        NOT NULL DEFAULT '#7c3aed',
  position   INTEGER     NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── TASKS TABLE ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.tasks (
  id          UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id     UUID        NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  list_id     UUID        NOT NULL REFERENCES public.lists(id) ON DELETE CASCADE,
  title       TEXT        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 240),
  description TEXT        CHECK (char_length(description) <= 600),
  status      TEXT        NOT NULL DEFAULT 'new'
                          CHECK (status IN ('new','progress','waiting','done')),
  priority    TEXT        NOT NULL DEFAULT 'mid'
                          CHECK (priority IN ('low','mid','high')),
  done        BOOLEAN     NOT NULL DEFAULT FALSE,
  position    INTEGER     NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── INDEXES ─────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_lists_user_id ON public.lists(user_id);
CREATE INDEX IF NOT EXISTS idx_tasks_user_id ON public.tasks(user_id);
CREATE INDEX IF NOT EXISTS idx_tasks_list_id ON public.tasks(list_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status  ON public.tasks(status);

-- ── UPDATED_AT TRIGGER ──────────────────────────────────────
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER profiles_updated_at BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER lists_updated_at    BEFORE UPDATE ON public.lists
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER tasks_updated_at    BEFORE UPDATE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ── AUTO-CREATE PROFILE ON SIGNUP ───────────────────────────
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
  default_list_id UUID;
BEGIN
  -- Create profile
  INSERT INTO public.profiles (id, email, display_name)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', SPLIT_PART(NEW.email, '@', 1))
  );

  -- Create 3 default lists
  INSERT INTO public.lists (user_id, name, color, position) VALUES
    (NEW.id, 'TRABALHO', '#7c3aed', 0),
    (NEW.id, 'PESSOAL',  '#2563eb', 1),
    (NEW.id, 'PROJETOS', '#059669', 2);

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ── ROW LEVEL SECURITY ──────────────────────────────────────
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lists    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks    ENABLE ROW LEVEL SECURITY;

-- profiles: users can only see/edit their own profile
CREATE POLICY "profiles: own row only" ON public.profiles
  FOR ALL USING (auth.uid() = id);

-- lists: users can only CRUD their own lists
CREATE POLICY "lists: own rows only" ON public.lists
  FOR ALL USING (auth.uid() = user_id);

-- tasks: users can only CRUD their own tasks
CREATE POLICY "tasks: own rows only" ON public.tasks
  FOR ALL USING (auth.uid() = user_id);

-- ── GRANTS ──────────────────────────────────────────────────
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT ALL   ON public.profiles TO authenticated;
GRANT ALL   ON public.lists    TO authenticated;
GRANT ALL   ON public.tasks    TO authenticated;
