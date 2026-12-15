// Konfigurasi Koneksi Supabase PulseTrade
// Anda bisa mengisi langsung di sini sebelum deploy, ATAU mengisi lewat UI aplikasi
// (akan tersimpan otomatis di browser pengguna).

const STORAGE_URL_KEY = 'https://eqkhwdzenjgddavntenz.supabase.co';
const STORAGE_ANON_KEY = 'pulsetrade_supabase_asb_publishable_n6OIdG5ll6vlfT8s2cNQFQ_wX2U7aBenon_key';

export const DEFAULT_SUPABASE_URL = 'https://eqkhwdzenjgddavntenz.supabase.co'
export const DEFAULT_SUPABASE_ANON_KEY = 'pulsetrade_supabase_asb_publishable_n6OIdG5ll6vlfT8s2cNQFQ_wX2U7aBenon_key';

export function getSupabaseConfig() {
  const savedUrl = localStorage.getItem(STORAGE_URL_KEY) || '';
  const savedKey = localStorage.getItem(STORAGE_ANON_KEY) || '';
  const url = (DEFAULT_SUPABASE_URL || savedUrl).trim();
  const anonKey = (DEFAULT_SUPABASE_ANON_KEY || savedKey).trim();
  return { url, anonKey, isConfigured: Boolean(url && anonKey) };
}

export function saveSupabaseConfig(url, anonKey) {
  localStorage.setItem(STORAGE_URL_KEY, String(url || '').trim());
  localStorage.setItem(STORAGE_ANON_KEY, String(anonKey || '').trim());
}

export function clearSupabaseConfig() {
  localStorage.removeItem(STORAGE_URL_KEY);
  localStorage.removeItem(STORAGE_ANON_KEY);
}
