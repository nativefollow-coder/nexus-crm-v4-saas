// ============================================================
// NEXUS CRM v4 — Supabase Client
// ============================================================

// Importar Supabase do CDN
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm'

// Configuração
const SUPABASE_URL = 'https://lwgfylgcguptdynuegdi.supabase.co'
const SUPABASE_ANON_KEY = 'sb_publishable_2VPXtMO-aywoFaM7VIplbA_Gg4xeL-e'

// Criar cliente
const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)

// Tornar disponível globalmente
window.supabase = supabase

// Exportar como default E nomeado
export default supabase
export { supabase }

console.log('✅ Supabase client initialized')