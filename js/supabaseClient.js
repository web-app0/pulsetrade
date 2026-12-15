import { getSupabaseConfig } from './config.js';

let supabaseInstance = null;
let cachedEndpointKey = '';

export function initSupabaseClient() {
  const cfg = getSupabaseConfig();
  if (!cfg.isConfigured) {
    supabaseInstance = null;
    cachedEndpointKey = '';
    return null;
  }

  const nextKey = cfg.url + '::' + cfg.anonKey;
  if (supabaseInstance && cachedEndpointKey === nextKey) {
    return supabaseInstance;
  }

  if (typeof window.supabase === 'undefined' || !window.supabase.createClient) {
    throw new Error('Library Supabase JS gagal dimuat. Periksa koneksi internet Anda.');
  }

  supabaseInstance = window.supabase.createClient(cfg.url, cfg.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false
    }
  });
  cachedEndpointKey = nextKey;
  return supabaseInstance;
}

function getClientOrThrow() {
  const client = initSupabaseClient();
  if (!client) {
    throw new Error('Koneksi Supabase belum dikonfigurasi.');
  }
  return client;
}

export async function ensureAnonymousSession() {
  const client = getClientOrThrow();

  const { data: sessionData, error: sessionErr } = await client.auth.getSession();
  if (!sessionErr && sessionData && sessionData.session && sessionData.session.user) {
    const profile = await ensureUserProfile(sessionData.session.user);
    return { user: sessionData.session.user, profile };
  }

  const { data, error } = await client.auth.signInAnonymously();
  if (error || !data || !data.user) {
    const msg = error && error.message ? error.message : 'Gagal membuat sesi otomatis.';
    if (msg.toLowerCase().includes('anonymous') && msg.toLowerCase().includes('disabled')) {
      throw new Error('Anonymous sign-ins belum aktif. Nyalakan "Allow anonymous sign-ins" di Dashboard Supabase -> Authentication -> Sign In / Providers.');
    }
    throw new Error(msg);
  }

  const profile = await ensureUserProfile(data.user);
  return { user: data.user, profile };
}

export async function logoutAccount() {
  const client = initSupabaseClient();
  if (!client) return;
  await client.auth.signOut();
}

export async function ensureUserProfile(user, fallbackUsername) {
  const client = getClientOrThrow();
  const uid = String(user.id);

  const { data: existing, error: fetchErr } = await client
    .from('profiles')
    .select('id, username, currency, theme')
    .eq('id', uid)
    .maybeSingle();

  if (fetchErr) {
    throw new Error('Tabel database belum siap. Pastikan supabase-setup.sql sudah dijalankan.');
  }

  if (existing) return existing;

  const defaultName = String(
    fallbackUsername ||
    (user.user_metadata && user.user_metadata.username) ||
    ('Trader-' + uid.slice(0, 6))
  );

  const { data: created, error: insertErr } = await client
    .from('profiles')
    .insert({
      id: uid,
      username: defaultName,
      currency: 'USD',
      theme: 'dark'
    })
    .select('id, username, currency, theme')
    .single();

  if (insertErr) {
    throw new Error(insertErr.message || 'Gagal menyiapkan profil pengguna.');
  }
  return created;
}

export async function updateUserPreferences(userId, updates) {
  const client = getClientOrThrow();
  const payload = {};
  if (updates.currency === 'IDR' || updates.currency === 'USD') {
    payload.currency = String(updates.currency);
  }
  if (updates.theme === 'dark' || updates.theme === 'light') {
    payload.theme = String(updates.theme);
  }

  const { data, error } = await client
    .from('profiles')
    .update(payload)
    .eq('id', String(userId))
    .select('id, username, currency, theme')
    .single();

  if (error) {
    throw new Error(error.message || 'Gagal menyimpan pengaturan.');
  }
  return data;
}

// ============================================================================
// Query Backend: Filter Periode, Kalender Bulanan & Pagination Harian
// ============================================================================
export function computeDateBounds(period, year, monthIndex, referenceDateStr) {
  const pad2 = (n) => String(n).padStart(2, '0');

  if (period === 'all') {
    return { startDate: null, endDate: null };
  }

  if (period === 'daily') {
    return { startDate: referenceDateStr, endDate: referenceDateStr };
  }

  if (period === 'weekly') {
    const ref = new Date(referenceDateStr + 'T00:00:00');
    const dayOfWeek = ref.getDay(); // 0 = Sun
    const startObj = new Date(ref);
    startObj.setDate(ref.getDate() - dayOfWeek);
    const endObj = new Date(startObj);
    endObj.setDate(startObj.getDate() + 6);

    const fmt = (d) => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    return { startDate: fmt(startObj), endDate: fmt(endObj) };
  }

  // Default: monthly
  const m = monthIndex + 1;
  const lastDay = new Date(year, monthIndex + 1, 0).getDate();
  return {
    startDate: year + '-' + pad2(m) + '-01',
    endDate: year + '-' + pad2(m) + '-' + pad2(lastDay)
  };
}

export async function fetchPeriodTradesAndSummary({ userId, period, year, monthIndex, referenceDate }) {
  const client = getClientOrThrow();
  const bounds = computeDateBounds(period, year, monthIndex, referenceDate);

  // 1. Panggil fungsi ringkasan agregasi di backend PostgreSQL
  const summaryPromise = client.rpc('getperiodsummary', {
    startdate: bounds.startDate,
    enddate: bounds.endDate
  });

  // 2. Ambil baris transaksi terfilter untuk kurva perkembangan & sparkline
  let query = client
    .from('trades')
    .select('id, userid, tradecode, tradetype, amount, tradedate, tradetime, createdat')
    .eq('userid', String(userId))
    .order('tradedate', { ascending: true })
    .order('tradetime', { ascending: true })
    .limit(1000);

  if (bounds.startDate) query = query.gte('tradedate', bounds.startDate);
  if (bounds.endDate) query = query.lte('tradedate', bounds.endDate);

  const [summaryRes, rowsRes] = await Promise.all([summaryPromise, query]);

  if (rowsRes.error) {
    throw new Error(rowsRes.error.message || 'Gagal memuat data trading.');
  }

  const trades = rowsRes.data || [];
  let summaryRow = summaryRes && summaryRes.data && summaryRes.data[0] ? summaryRes.data[0] : null;

  // Fallback jika RPC belum tersedia
  if (!summaryRow) {
    summaryRow = calculateSummaryFromList(trades);
  } else {
    summaryRow = {
      totalprofit: Number(summaryRow.totalprofit || 0),
      totalloss: Number(summaryRow.totalloss || 0),
      netprofit: Number(summaryRow.netprofit || 0),
      wincount: Number(summaryRow.wincount || 0),
      losscount: Number(summaryRow.losscount || 0),
      totalcount: Number(summaryRow.totalcount || 0)
    };
  }

  return { summary: summaryRow, trades };
}

export async function fetchMonthTrades({ userId, year, monthIndex }) {
  const client = getClientOrThrow();
  const bounds = computeDateBounds('monthly', year, monthIndex, '');

  const { data, error } = await client
    .from('trades')
    .select('id, userid, tradecode, tradetype, amount, tradedate, tradetime, createdat')
    .eq('userid', String(userId))
    .gte('tradedate', bounds.startDate)
    .lte('tradedate', bounds.endDate)
    .order('tradedate', { ascending: false })
    .order('tradetime', { ascending: false });

  if (error) {
    throw new Error(error.message || 'Gagal memuat data kalender.');
  }
  return data || [];
}

export async function fetchDailyTradesPaginated({ userId, dateStr, limit = 15, offset = 0 }) {
  const client = getClientOrThrow();
  const safeLimit = Number(limit);
  const safeOffset = Number(offset);

  const { data, error } = await client
    .from('trades')
    .select('id, userid, tradecode, tradetype, amount, tradedate, tradetime, createdat')
    .eq('userid', String(userId))
    .eq('tradedate', String(dateStr))
    .order('tradetime', { ascending: false })
    .order('createdat', { ascending: false })
    .range(safeOffset, safeOffset + safeLimit);

  if (error) {
    throw new Error(error.message || 'Gagal memuat riwayat harian.');
  }

  const rows = data || [];
  const hasMore = rows.length > safeLimit;
  const items = hasMore ? rows.slice(0, safeLimit) : rows;
  return { items, hasMore, nextOffset: safeOffset + items.length };
}

export async function createTradeRecord({ userId, amount, tradeType, tradeDate, tradeTime }) {
  const client = getClientOrThrow();
  const cleanAmount = Number(amount);
  const cleanType = tradeType === 'loss' ? 'loss' : 'profit';
  const cleanDate = String(tradeDate);
  const cleanTime = String(tradeTime);

  if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
    throw new Error('Nominal harus lebih besar dari 0.');
  }

  const prefix = 'PT-' + cleanDate.slice(0, 7).replace('-', '');

  // Generate kode sekuensial anti-tabrakan via RPC backend (retry maks 3x jika race condition)
  for (let attempt = 0; attempt < 3; attempt++) {
    let generatedCode = '';
    const { data: rpcCode, error: rpcErr } = await client.rpc('generatetradecode', {
      prefixinput: prefix
    });

    if (!rpcErr && rpcCode) {
      generatedCode = String(rpcCode);
    } else {
      generatedCode = prefix + '-' + String(Date.now()).slice(-4);
    }

    const { data, error } = await client
      .from('trades')
      .insert({
        userid: String(userId),
        tradecode: generatedCode,
        tradetype: cleanType,
        amount: cleanAmount,
        tradedate: cleanDate,
        tradetime: cleanTime
      })
      .select('id, userid, tradecode, tradetype, amount, tradedate, tradetime, createdat')
      .single();

    if (!error) return data;
    if (error.code !== '23505' || attempt === 2) {
      throw new Error(error.message || 'Gagal menyimpan catatan trading.');
    }
  }
}

export async function updateTradeRecord({ userId, tradeId, amount, tradeType, tradeDate }) {
  const client = getClientOrThrow();
  const cleanAmount = Number(amount);
  const cleanType = tradeType === 'loss' ? 'loss' : 'profit';
  const cleanDate = String(tradeDate);

  if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
    throw new Error('Nominal harus lebih besar dari 0.');
  }

  const { data, error } = await client
    .from('trades')
    .update({
      amount: cleanAmount,
      tradetype: cleanType,
      tradedate: cleanDate
    })
    .eq('id', String(tradeId))
    .eq('userid', String(userId))
    .select('id, userid, tradecode, tradetype, amount, tradedate, tradetime, createdat')
    .single();

  if (error) {
    throw new Error(error.message || 'Gagal memperbarui catatan trading.');
  }
  return data;
}

export async function deleteTradeRecord({ userId, tradeId }) {
  const client = getClientOrThrow();
  const { error } = await client
    .from('trades')
    .delete()
    .eq('id', String(tradeId))
    .eq('userid', String(userId));

  if (error) {
    throw new Error(error.message || 'Gagal menghapus catatan trading.');
  }
}

export async function fetchAllTradesForBackup(userId) {
  const client = getClientOrThrow();
  const { data, error } = await client
    .from('trades')
    .select('tradecode, tradetype, amount, tradedate, tradetime, createdat')
    .eq('userid', String(userId))
    .order('tradedate', { ascending: true })
    .order('tradetime', { ascending: true });

  if (error) {
    throw new Error(error.message || 'Gagal mengambil data backup.');
  }
  return data || [];
}

export async function importBackupTrades(userId, records) {
  const client = getClientOrThrow();
  let importedCount = 0;

  for (const item of records) {
    const amt = Number(item.amount);
    const tType = item.tradetype === 'loss' ? 'loss' : 'profit';
    const tDate = String(item.tradedate || '').slice(0, 10);
    const tTime = String(item.tradetime || '12:00').slice(0, 5);

    if (!Number.isFinite(amt) || amt <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(tDate)) {
      continue;
    }

    await createTradeRecord({
      userId,
      amount: amt,
      tradeType: tType,
      tradeDate: tDate,
      tradeTime: tTime
    });
    importedCount++;
  }

  return importedCount;
}

export function calculateSummaryFromList(list) {
  let totalprofit = 0;
  let totalloss = 0;
  let wincount = 0;
  let losscount = 0;

  for (const item of list) {
    const val = Number(item.amount || 0);
    if (item.tradetype === 'profit') {
      totalprofit += val;
      wincount += 1;
    } else {
      totalloss += val;
      losscount += 1;
    }
  }

  return {
    totalprofit,
    totalloss,
    netprofit: totalprofit - totalloss,
    wincount,
    losscount,
    totalcount: wincount + losscount
  };
}
