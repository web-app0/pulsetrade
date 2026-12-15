import { getSupabaseConfig, saveSupabaseConfig, clearSupabaseConfig } from './config.js';
import {
  initSupabaseClient,
  getCurrentSessionUser,
  registerWithPin,
  loginWithPin,
  logoutAccount,
  updateUserPreferences,
  fetchPeriodTradesAndSummary,
  fetchMonthTrades,
  fetchDailyTradesPaginated,
  createTradeRecord,
  updateTradeRecord,
  deleteTradeRecord,
  fetchAllTradesForBackup,
  importBackupTrades,
  calculateSummaryFromList
} from './supabaseClient.js';
import {
  resetAllCache,
  setAuthUser,
  getAuthUser,
  getProfileState,
  updateProfileState,
  getPeriodCache,
  setPeriodCache,
  getCalendarMonthCache,
  setCalendarMonthCache,
  getDailyCache,
  setDailyCache,
  applyOptimisticCreate,
  applyOptimisticUpdate,
  applyOptimisticDelete,
  invalidateDataCaches
} from './stateCache.js';
import { renderSparkline, renderWinRateDonut, renderProfitCurveChart } from './charts.js';

// ============================================================================
// App Navigation & UI State
// ============================================================================
const todayObj = new Date();
const pad2 = (n) => String(n).padStart(2, '0');
const TODAY_STR = todayObj.getFullYear() + '-' + pad2(todayObj.getMonth() + 1) + '-' + pad2(todayObj.getDate());

const uiState = {
  currentView: 'setup',
  previousView: 'calendar',
  authMode: 'login',
  calYear: todayObj.getFullYear(),
  calMonth: todayObj.getMonth(), // 0-indexed
  calPeriod: 'monthly',
  anaPeriod: 'monthly',
  selectedDate: TODAY_STR,
  editingTrade: null, // null = Add, object = Edit
  tradeTypeChoice: 'profit',
  deferredInstallPrompt: null
};

const MONTHS_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];
const MONTHS_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

// ============================================================================
// Helpers: Formatting, Theme, Toast, Modal, Count-up Animation
// ============================================================================
function getCurrency() {
  return getProfileState().currency || 'USD';
}

function formatMoneyRaw(absVal, currency) {
  const num = Math.abs(Number(absVal || 0));
  if (currency === 'IDR') {
    return 'Rp ' + Math.round(num).toLocaleString('id-ID');
  }
  return '$' + num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatSignedMoney(val, showPlusForZero = true) {
  const num = Number(val || 0);
  const curr = getCurrency();
  const prefix = num > 0 ? '+' : num < 0 ? '-' : (showPlusForZero ? '+' : '');
  return prefix + formatMoneyRaw(num, curr);
}

function formatIndonesianDate(dateStr) {
  if (!dateStr) return '-';
  const parts = String(dateStr).split('-');
  if (parts.length !== 3) return dateStr;
  const y = Number(parts[0]);
  const m = Number(parts[1]) - 1;
  const d = Number(parts[2]);
  return d + ' ' + (MONTHS_ID[m] || '') + ' ' + y;
}

function formatShortDateLabel(dateStr) {
  const parts = String(dateStr).split('-');
  if (parts.length !== 3) return dateStr;
  const m = Number(parts[1]) - 1;
  const d = Number(parts[2]);
  return (MONTHS_SHORT[m] || '') + ' ' + d;
}

function applyTheme(theme) {
  const cleanTheme = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', cleanTheme);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', cleanTheme === 'light' ? '#EEF2FF' : '#0D1021');
  }
  const toggleEl = document.getElementById('themeToggleInput');
  const labelEl = document.getElementById('themeModeText');
  if (toggleEl) toggleEl.checked = cleanTheme === 'dark';
  if (labelEl) labelEl.textContent = cleanTheme === 'dark' ? 'Dark Mode' : 'Light Mode';
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const pill = document.createElement('div');
  pill.className = 'toast-pill ' + type;

  const iconColor = type === 'success' ? '#34D399' : type === 'error' ? '#FB7185' : '#A78BFA';
  const iconSvg = type === 'success'
    ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="' + iconColor + '" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>'
    : type === 'error'
      ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="' + iconColor + '" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>'
      : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="' + iconColor + '" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>';

  const textSpan = document.createElement('span');
  textSpan.textContent = String(message);

  pill.innerHTML = iconSvg;
  pill.appendChild(textSpan);
  container.appendChild(pill);

  setTimeout(() => {
    pill.style.opacity = '0';
    pill.style.transform = 'translateY(-8px)';
    pill.style.transition = 'all 0.2s ease';
    setTimeout(() => pill.remove(), 220);
  }, 3200);
}

function openModal(title, bodyHtmlOrNode) {
  const backdrop = document.getElementById('customModalBackdrop');
  const titleEl = document.getElementById('modalTitle');
  const bodyEl = document.getElementById('modalBody');
  if (!backdrop || !titleEl || !bodyEl) return;

  titleEl.textContent = title;
  bodyEl.innerHTML = '';
  if (typeof bodyHtmlOrNode === 'string') {
    bodyEl.innerHTML = bodyHtmlOrNode;
  } else if (bodyHtmlOrNode instanceof Node) {
    bodyEl.appendChild(bodyHtmlOrNode);
  }
  backdrop.classList.remove('hidden');
}

function closeModal() {
  const backdrop = document.getElementById('customModalBackdrop');
  if (backdrop) backdrop.classList.add('hidden');
}

const activeAnimations = new WeakMap();
function animateNumber(el, targetVal, formatter) {
  if (!el) return;
  const prevAnim = activeAnimations.get(el);
  if (prevAnim) cancelAnimationFrame(prevAnim);

  const startVal = Number(el.getAttribute('data-anim-val') || 0);
  const endVal = Number(targetVal || 0);
  const duration = 480;
  const startTime = performance.now();

  if (Math.abs(endVal - startVal) < 0.001) {
    el.textContent = formatter(endVal);
    el.setAttribute('data-anim-val', String(endVal));
    return;
  }

  function step(now) {
    const progress = Math.min(1, (now - startTime) / duration);
    const eased = 1 - Math.pow(1 - progress, 3);
    const current = startVal + (endVal - startVal) * eased;
    el.textContent = formatter(current);

    if (progress < 1) {
      const rafId = requestAnimationFrame(step);
      activeAnimations.set(el, rafId);
    } else {
      el.textContent = formatter(endVal);
      el.setAttribute('data-anim-val', String(endVal));
      activeAnimations.delete(el);
    }
  }

  const rafId = requestAnimationFrame(step);
  activeAnimations.set(el, rafId);
}

function positionTabSlider(containerEl, sliderEl) {
  if (!containerEl || !sliderEl) return;
  const activeBtn = containerEl.querySelector('.pill-tab.active');
  if (!activeBtn) return;
  const containerRect = containerEl.getBoundingClientRect();
  const btnRect = activeBtn.getBoundingClientRect();
  if (btnRect.width === 0) return;

  sliderEl.style.width = btnRect.width + 'px';
  sliderEl.style.transform = 'translateX(' + (btnRect.left - containerRect.left - 4) + 'px)';
}

// ============================================================================
// Screen Router
// ============================================================================
const SCREENS = {
  setup: 'viewSetup',
  auth: 'viewAuth',
  calendar: 'viewCalendar',
  daily: 'viewDaily',
  addTrade: 'viewAddTrade',
  analytics: 'viewAnalytics',
  settings: 'viewSettings',
  success: 'viewSuccess'
};

function switchView(targetKey) {
  if (uiState.currentView !== targetKey && uiState.currentView !== 'success' && uiState.currentView !== 'addTrade') {
    uiState.previousView = uiState.currentView;
  }
  uiState.currentView = targetKey;

  Object.entries(SCREENS).forEach(([key, id]) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (key === targetKey) {
      el.classList.remove('hidden');
    } else {
      el.classList.add('hidden');
    }
  });

  // Bottom nav hanya tampil di Calendar & Analytics
  const bottomNav = document.getElementById('bottomNav');
  if (bottomNav) {
    const showNav = targetKey === 'calendar' || targetKey === 'analytics';
    bottomNav.classList.toggle('hidden', !showNav);

    bottomNav.querySelectorAll('.nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-nav') === targetKey);
    });
  }

  // Sinkronkan posisi slider tab setelah frame tampil
  requestAnimationFrame(() => {
    if (targetKey === 'calendar') {
      positionTabSlider(document.getElementById('calendarPeriodTabs'), document.getElementById('calendarTabSlider'));
    } else if (targetKey === 'analytics') {
      positionTabSlider(document.getElementById('analyticsPeriodTabs'), document.getElementById('analyticsTabSlider'));
    }
  });
}

// ============================================================================
// Screen 1: Calendar Dashboard Logic
// ============================================================================
function getPeriodLabelText(period) {
  if (period === 'weekly') return 'Net Profit This Week';
  if (period === 'daily') return 'Net Profit Today';
  if (period === 'all') return 'Net Profit All Time';
  return 'Net Profit This Month';
}

function calcGrowthPercent(summary) {
  const volume = Number(summary.totalprofit || 0) + Number(summary.totalloss || 0);
  if (volume <= 0) return 0;
  return ((Number(summary.netprofit || 0) / volume) * 100);
}

async function renderCalendarDashboard(forceFetch = false) {
  const user = getAuthUser();
  if (!user) return;

  const profile = getProfileState();
  const avatarInitial = document.getElementById('avatarInitial');
  if (avatarInitial) {
    avatarInitial.textContent = (profile.username || 'P').slice(0, 1).toUpperCase();
  }

  // 1. Render grid bulan kalender (dari cache atau backend)
  const ymKey = uiState.calYear + '-' + pad2(uiState.calMonth + 1);
  let monthTrades = forceFetch ? null : getCalendarMonthCache(ymKey);
  if (!monthTrades) {
    monthTrades = await fetchMonthTrades({
      userId: user.id,
      year: uiState.calYear,
      monthIndex: uiState.calMonth
    });
    setCalendarMonthCache(ymKey, monthTrades);
  }
  paintCalendarGrid(monthTrades);

  // 2. Render Ringkasan Periode & Sparkline
  const periodKey = uiState.calPeriod + ':' + uiState.calYear + '-' + uiState.calMonth + ':' + uiState.selectedDate;
  let periodData = forceFetch ? null : getPeriodCache(periodKey);
  if (!periodData) {
    periodData = await fetchPeriodTradesAndSummary({
      userId: user.id,
      period: uiState.calPeriod,
      year: uiState.calYear,
      monthIndex: uiState.calMonth,
      referenceDate: uiState.selectedDate
    });
    setPeriodCache(periodKey, periodData);
  }

  const { summary, trades } = periodData;
  const isPositive = summary.netprofit >= 0;
  const heroCard = document.getElementById('calendarHeroCard');
  if (heroCard) {
    heroCard.classList.toggle('is-positive', isPositive);
    heroCard.classList.toggle('is-negative', !isPositive);
  }

  const labelEl = document.getElementById('heroPeriodLabel');
  if (labelEl) labelEl.textContent = getPeriodLabelText(uiState.calPeriod);

  animateNumber(document.getElementById('heroNetProfit'), summary.netprofit, (v) => formatSignedMoney(v, true));

  const growthPct = calcGrowthPercent(summary);
  const badgeEl = document.getElementById('heroGrowthBadge');
  if (badgeEl) {
    const badgePositive = growthPct >= 0;
    badgeEl.className = 'growth-pill ' + (badgePositive ? 'positive' : 'negative');
    const arrowSvg = badgePositive
      ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>'
      : '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
    badgeEl.innerHTML = arrowSvg + '<span>' + (badgePositive ? '+' : '') + growthPct.toFixed(1) + '%</span>';
  }

  renderSparkline(document.getElementById('heroSparkline'), trades, isPositive);

  animateNumber(document.getElementById('calTotalProfit'), summary.totalprofit, (v) => '+' + formatMoneyRaw(v, getCurrency()));
  animateNumber(document.getElementById('calTotalLoss'), summary.totalloss, (v) => '-' + formatMoneyRaw(v, getCurrency()));

  const winRate = summary.totalcount > 0 ? Math.round((summary.wincount / summary.totalcount) * 100) : 0;
  animateNumber(document.getElementById('calWinRate'), winRate, (v) => Math.round(v) + '%');
}

function paintCalendarGrid(monthTrades) {
  const titleEl = document.getElementById('calendarMonthTitle');
  const gridEl = document.getElementById('calendarGrid');
  if (!titleEl || !gridEl) return;

  titleEl.textContent = MONTHS_EN[uiState.calMonth] + ' ' + uiState.calYear;

  // Hitung net profit per tanggal di bulan ini
  const dayNetMap = new Map();
  for (const t of monthTrades) {
    const key = String(t.tradedate);
    const delta = t.tradetype === 'profit' ? Number(t.amount) : -Number(t.amount);
    dayNetMap.set(key, (dayNetMap.get(key) || 0) + delta);
  }

  const firstDayOfMonth = new Date(uiState.calYear, uiState.calMonth, 1).getDay(); // 0=Sun
  const daysInMonth = new Date(uiState.calYear, uiState.calMonth + 1, 0).getDate();
  const prevMonthDays = new Date(uiState.calYear, uiState.calMonth, 0).getDate();

  const totalCells = Math.ceil((firstDayOfMonth + daysInMonth) / 7) * 7;
  let html = '';

  for (let i = 0; i < totalCells; i++) {
    let dayNum = 0;
    let isOutside = false;
    let cellDateStr = '';

    if (i < firstDayOfMonth) {
      dayNum = prevMonthDays - firstDayOfMonth + i + 1;
      isOutside = true;
      const prevM = uiState.calMonth === 0 ? 12 : uiState.calMonth;
      const prevY = uiState.calMonth === 0 ? uiState.calYear - 1 : uiState.calYear;
      cellDateStr = prevY + '-' + pad2(prevM) + '-' + pad2(dayNum);
    } else if (i >= firstDayOfMonth + daysInMonth) {
      dayNum = i - (firstDayOfMonth + daysInMonth) + 1;
      isOutside = true;
      const nextM = uiState.calMonth === 11 ? 1 : uiState.calMonth + 2;
      const nextY = uiState.calMonth === 11 ? uiState.calYear + 1 : uiState.calYear;
      cellDateStr = nextY + '-' + pad2(nextM) + '-' + pad2(dayNum);
    } else {
      dayNum = i - firstDayOfMonth + 1;
      cellDateStr = uiState.calYear + '-' + pad2(uiState.calMonth + 1) + '-' + pad2(dayNum);
    }

    const classes = ['cal-day'];
    if (isOutside) classes.push('is-outside');
    if (cellDateStr === TODAY_STR) classes.push('is-today');
    if (cellDateStr === uiState.selectedDate) classes.push('is-selected');

    if (!isOutside && dayNetMap.has(cellDateStr)) {
      const net = dayNetMap.get(cellDateStr);
      if (net > 0) classes.push('is-profit');
      else if (net < 0) classes.push('is-loss');
    }

    html += '<button type="button" class="' + classes.join(' ') + '" data-date="' + cellDateStr + '">' + dayNum + '</button>';
  }

  gridEl.innerHTML = html;
}

// ============================================================================
// Screen 2: Daily Detail Logic (Backend Paginated + Cache)
// ============================================================================
async function openDailyDetail(dateStr, forceFetch = false) {
  const user = getAuthUser();
  if (!user) return;

  uiState.selectedDate = dateStr;
  document.getElementById('dailyTitleDate').textContent = formatIndonesianDate(dateStr);
  const jumpInput = document.getElementById('dailyJumpInput');
  if (jumpInput) jumpInput.value = dateStr;

  switchView('daily');

  let dailyData = forceFetch ? null : getDailyCache(dateStr);
  if (!dailyData) {
    const res = await fetchDailyTradesPaginated({
      userId: user.id,
      dateStr,
      limit: 15,
      offset: 0
    });
    dailyData = { items: res.items, hasMore: res.hasMore, offset: res.nextOffset };
    setDailyCache(dateStr, dailyData);
  }

  renderDailyListUI(dailyData);
}

async function loadMoreDailyTrades() {
  const user = getAuthUser();
  if (!user) return;
  const current = getDailyCache(uiState.selectedDate);
  if (!current || !current.hasMore) return;

  const btn = document.getElementById('btnLoadMoreDaily');
  if (btn) btn.disabled = true;

  try {
    const res = await fetchDailyTradesPaginated({
      userId: user.id,
      dateStr: uiState.selectedDate,
      limit: 15,
      offset: current.offset
    });
    const merged = {
      items: [...current.items, ...res.items],
      hasMore: res.hasMore,
      offset: res.nextOffset
    };
    setDailyCache(uiState.selectedDate, merged);
    renderDailyListUI(merged);
  } catch (err) {
    showToast(err.message || 'Gagal memuat halaman berikutnya.', 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

function renderDailyListUI(dailyData) {
  const items = dailyData.items || [];
  const summary = calculateSummaryFromList(items);
  const isPositive = summary.netprofit >= 0;

  const heroCard = document.getElementById('dailyHeroCard');
  if (heroCard) {
    heroCard.classList.toggle('is-positive', isPositive);
    heroCard.classList.toggle('is-negative', !isPositive);
  }

  animateNumber(document.getElementById('dailyNetAmount'), summary.netprofit, (v) => formatSignedMoney(v, true));

  const badgeEl = document.getElementById('dailyStatusBadge');
  if (badgeEl) {
    if (items.length === 0) {
      badgeEl.className = 'growth-pill positive';
      badgeEl.innerHTML = '<span>Belum ada</span>';
    } else if (isPositive) {
      badgeEl.className = 'growth-pill positive';
      badgeEl.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg><span>Profit</span>';
    } else {
      badgeEl.className = 'growth-pill negative';
      badgeEl.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg><span>Loss</span>';
    }
  }

  const orderedForSpark = [...items].reverse();
  renderSparkline(document.getElementById('dailySparkline'), orderedForSpark, isPositive);

  document.getElementById('dailyTradeCount').textContent = items.length + ' Transaksi';

  const listEl = document.getElementById('dailyTradeList');
  if (!listEl) return;

  if (items.length === 0) {
    listEl.innerHTML =
      '<div class="glass-card empty-state-box">' +
        '<div class="empty-state-icon">' +
          '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>' +
        '</div>' +
        '<strong style="color:var(--text-primary);font-size:15px;">Belum ada catatan di tanggal ini</strong>' +
        '<span style="font-size:12.5px;">Ketuk tombol + Tambah Hasil di bawah untuk mencatat profit atau loss kamu.</span>' +
      '</div>';
  } else {
    const curr = getCurrency();
    let html = '';
    items.forEach((item, idx) => {
      const isProf = item.tradetype === 'profit';
      const iconSvg = isProf
        ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7"/><path d="M7 7h10v10"/></svg>'
        : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7 17 17"/><path d="M17 7v10H7"/></svg>';
      const signStr = isProf ? '+ ' : '- ';
      const delay = Math.min(idx * 45, 250);

      html +=
        '<div class="glass-card trade-item-card" style="animation-delay:' + delay + 'ms;">' +
          '<div class="trade-item-left">' +
            '<span class="trade-circle-icon ' + (isProf ? 'profit' : 'loss') + '">' + iconSvg + '</span>' +
            '<div class="trade-meta">' +
              '<span class="trade-type-label">' + (isProf ? 'Profit' : 'Loss') + '</span>' +
              '<div class="trade-sub-meta">' +
                '<span>' + escapeHtml(item.tradetime || '00:00') + '</span>' +
                '<span class="trade-code-chip">' + escapeHtml(item.tradecode || '') + '</span>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="trade-item-right">' +
            '<span class="trade-amount-text tabular-nums ' + (isProf ? 'profit' : 'loss') + '">' + signStr + formatMoneyRaw(item.amount, curr) + '</span>' +
            '<button type="button" class="trade-kebab-btn" data-action="kebab" data-id="' + escapeHtml(item.id) + '" aria-label="Menu Transaksi">' +
              '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/></svg>' +
            '</button>' +
          '</div>' +
        '</div>';
    });
    listEl.innerHTML = html;
  }

  const loadMoreBtn = document.getElementById('btnLoadMoreDaily');
  if (loadMoreBtn) {
    loadMoreBtn.classList.toggle('hidden', !dailyData.hasMore);
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function openTradeActionMenu(tradeId) {
  const daily = getDailyCache(uiState.selectedDate);
  if (!daily) return;
  const trade = daily.items.find((t) => t.id === tradeId);
  if (!trade) return;

  const wrapper = document.createElement('div');
  wrapper.className = 'modal-action-list';

  const info = document.createElement('p');
  info.style.margin = '0 0 4px';
  info.textContent = (trade.tradetype === 'profit' ? 'Profit ' : 'Loss ') +
    formatMoneyRaw(trade.amount, getCurrency()) + ' (' + trade.tradecode + ')';

  const btnEdit = document.createElement('button');
  btnEdit.type = 'button';
  btnEdit.className = 'btn-outline-glass full-width';
  btnEdit.textContent = 'Edit Catatan Trading';
  btnEdit.addEventListener('click', () => {
    closeModal();
    openAddOrEditTrade(trade);
  });

  const btnDel = document.createElement('button');
  btnDel.type = 'button';
  btnDel.className = 'btn-danger-outline full-width';
  btnDel.style.marginTop = '0';
  btnDel.textContent = 'Hapus Catatan Ini';
  btnDel.addEventListener('click', () => {
    confirmDeleteTrade(trade);
  });

  wrapper.appendChild(info);
  wrapper.appendChild(btnEdit);
  wrapper.appendChild(btnDel);
  openModal('Aksi Transaksi', wrapper);
}

function confirmDeleteTrade(trade) {
  const wrapper = document.createElement('div');
  wrapper.className = 'modal-action-list';

  const msg = document.createElement('p');
  msg.style.margin = '0 0 6px';
  msg.textContent = 'Yakin ingin menghapus transaksi ' + trade.tradecode + ' senilai ' + formatMoneyRaw(trade.amount, getCurrency()) + '?';

  const btnConfirm = document.createElement('button');
  btnConfirm.type = 'button';
  btnConfirm.className = 'btn-danger-outline full-width';
  btnConfirm.style.marginTop = '0';
  btnConfirm.textContent = 'Ya, Hapus Permanen';

  const btnCancel = document.createElement('button');
  btnCancel.type = 'button';
  btnCancel.className = 'btn-outline-glass full-width';
  btnCancel.textContent = 'Batal';
  btnCancel.addEventListener('click', closeModal);

  btnConfirm.addEventListener('click', async () => {
    btnConfirm.disabled = true;
    btnConfirm.textContent = 'Menghapus...';
    try {
      const user = getAuthUser();
      await deleteTradeRecord({ userId: user.id, tradeId: trade.id });
      applyOptimisticDelete(trade.id, trade.tradedate);
      closeModal();
      showToast('Catatan trading dihapus.', 'success');
      const updatedDaily = getDailyCache(uiState.selectedDate);
      if (updatedDaily) renderDailyListUI(updatedDaily);
    } catch (err) {
      showToast(err.message || 'Gagal menghapus catatan.', 'error');
    } finally {
      btnConfirm.disabled = false;
      btnConfirm.textContent = 'Ya, Hapus Permanen';
    }
  });

  wrapper.appendChild(msg);
  wrapper.appendChild(btnConfirm);
  wrapper.appendChild(btnCancel);
  openModal('Konfirmasi Hapus', wrapper);
}

// ============================================================================
// Screen 3 & 6: Add / Edit Trade & Confetti Success Screen
// ============================================================================
function openAddOrEditTrade(tradeToEdit = null) {
  uiState.editingTrade = tradeToEdit;
  const headingEl = document.getElementById('addTradeHeading');
  const btnLabel = document.getElementById('btnSaveTradeLabel');
  const amountInput = document.getElementById('tradeAmountInput');
  const dateInput = document.getElementById('tradeDateInput');
  const currPrefix = document.getElementById('tradeCurrencySymbol');

  const curr = getCurrency();
  if (currPrefix) currPrefix.textContent = curr === 'IDR' ? 'Rp' : '$';
  if (amountInput) {
    amountInput.step = curr === 'IDR' ? '1' : '0.01';
    amountInput.placeholder = curr === 'IDR' ? '500000' : '100.00';
  }

  if (tradeToEdit) {
    if (headingEl) headingEl.textContent = 'Edit Hasil Trading';
    if (btnLabel) btnLabel.textContent = 'Perbarui Hasil';
    if (amountInput) amountInput.value = String(tradeToEdit.amount);
    if (dateInput) dateInput.value = tradeToEdit.tradedate;
    setTradeTypeChoice(tradeToEdit.tradetype);
  } else {
    if (headingEl) headingEl.textContent = 'Tambah Hasil Trading';
    if (btnLabel) btnLabel.textContent = 'Simpan Hasil';
    if (amountInput) amountInput.value = '';
    if (dateInput) dateInput.value = uiState.selectedDate || TODAY_STR;
    setTradeTypeChoice('profit');
  }

  updateTradeDateDisplay();
  switchView('addTrade');
  setTimeout(() => {
    if (amountInput) amountInput.focus();
  }, 180);
}

function setTradeTypeChoice(type) {
  uiState.tradeTypeChoice = type === 'loss' ? 'loss' : 'profit';
  const btnP = document.getElementById('btnTypeProfit');
  const btnL = document.getElementById('btnTypeLoss');
  if (btnP) btnP.classList.toggle('active', uiState.tradeTypeChoice === 'profit');
  if (btnL) btnL.classList.toggle('active', uiState.tradeTypeChoice === 'loss');
}

function updateTradeDateDisplay() {
  const dateInput = document.getElementById('tradeDateInput');
  const displayEl = document.getElementById('tradeDateDisplay');
  if (dateInput && displayEl) {
    displayEl.textContent = formatIndonesianDate(dateInput.value || TODAY_STR);
  }
}

async function handleSaveTradeSubmit() {
  const user = getAuthUser();
  if (!user) return;

  const btn = document.getElementById('btnSaveTrade');
  const label = document.getElementById('btnSaveTradeLabel');
  const amountVal = Number(document.getElementById('tradeAmountInput').value);
  const dateVal = String(document.getElementById('tradeDateInput').value || TODAY_STR);
  const typeVal = uiState.tradeTypeChoice;

  if (!Number.isFinite(amountVal) || amountVal <= 0) {
    showToast('Masukkan nominal lebih besar dari 0.', 'error');
    return;
  }

  btn.disabled = true;
  const origText = label.textContent;
  label.textContent = 'Menyimpan...';

  try {
    if (uiState.editingTrade) {
      const oldDate = uiState.editingTrade.tradedate;
      const updated = await updateTradeRecord({
        userId: user.id,
        tradeId: uiState.editingTrade.id,
        amount: amountVal,
        tradeType: typeVal,
        tradeDate: dateVal
      });
      applyOptimisticUpdate(updated, oldDate);
      document.getElementById('successSubtext').textContent = 'Catatan trading berhasil diperbarui.';
    } else {
      const now = new Date();
      const timeStr = pad2(now.getHours()) + ':' + pad2(now.getMinutes());
      const created = await createTradeRecord({
        userId: user.id,
        amount: amountVal,
        tradeType: typeVal,
        tradeDate: dateVal,
        tradeTime: timeStr
      });
      applyOptimisticCreate(created);
      document.getElementById('successSubtext').textContent = 'Hasil trading kamu telah berhasil dicatat.';
    }

    uiState.selectedDate = dateVal;
    const dParts = dateVal.split('-');
    uiState.calYear = Number(dParts[0]);
    uiState.calMonth = Number(dParts[1]) - 1;

    switchView('success');
    launchConfetti();
  } catch (err) {
    showToast(err.message || 'Gagal menyimpan catatan.', 'error');
  } finally {
    btn.disabled = false;
    label.textContent = origText;
  }
}

function launchConfetti() {
  const canvas = document.getElementById('confettiCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  canvas.width = canvas.offsetWidth;
  canvas.height = canvas.offsetHeight;

  const colors = ['#34D399', '#8B5CF6', '#6366F1', '#F472B6', '#38BDF8', '#FBBF24'];
  const pieces = Array.from({ length: 46 }, () => ({
    x: canvas.width * (0.15 + Math.random() * 0.7),
    y: canvas.height * (0.18 + Math.random() * 0.25),
    vx: (Math.random() - 0.5) * 6,
    vy: (Math.random() - 0.8) * 7 - 1.5,
    size: 5 + Math.random() * 5,
    rot: Math.random() * Math.PI * 2,
    vRot: (Math.random() - 0.5) * 0.2,
    color: colors[Math.floor(Math.random() * colors.length)],
    alpha: 1
  }));

  let frame = 0;
  function tick() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    let alive = false;

    for (const p of pieces) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.16;
      p.rot += p.vRot;
      if (frame > 45) p.alpha -= 0.022;
      if (p.alpha > 0 && p.y < canvas.height + 20) alive = true;

      ctx.save();
      ctx.globalAlpha = Math.max(0, p.alpha);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.65);
      ctx.restore();
    }

    frame++;
    if (alive && uiState.currentView === 'success') {
      requestAnimationFrame(tick);
    } else {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  requestAnimationFrame(tick);
}

// ============================================================================
// Screen 4: Analytics Logic
// ============================================================================
async function renderAnalyticsScreen(forceFetch = false) {
  const user = getAuthUser();
  if (!user) return;

  const periodKey = uiState.anaPeriod + ':' + uiState.calYear + '-' + uiState.calMonth + ':' + uiState.selectedDate;
  let periodData = forceFetch ? null : getPeriodCache(periodKey);
  if (!periodData) {
    periodData = await fetchPeriodTradesAndSummary({
      userId: user.id,
      period: uiState.anaPeriod,
      year: uiState.calYear,
      monthIndex: uiState.calMonth,
      referenceDate: uiState.selectedDate
    });
    setPeriodCache(periodKey, periodData);
  }

  const { summary, trades } = periodData;
  const curr = getCurrency();
  const winRate = summary.totalcount > 0 ? Math.round((summary.wincount / summary.totalcount) * 100) : 0;

  animateNumber(document.getElementById('anaTotalProfit'), summary.totalprofit, (v) => '+' + formatMoneyRaw(v, curr));
  animateNumber(document.getElementById('anaTotalLoss'), summary.totalloss, (v) => '-' + formatMoneyRaw(v, curr));

  const netEl = document.getElementById('anaNetProfit');
  if (netEl) {
    netEl.classList.toggle('profit', summary.netprofit >= 0);
    netEl.classList.toggle('loss', summary.netprofit < 0);
    animateNumber(netEl, summary.netprofit, (v) => formatSignedMoney(v, true));
  }

  animateNumber(document.getElementById('anaWinRate'), winRate, (v) => Math.round(v) + '%');
  renderWinRateDonut(document.getElementById('anaWinDonut'), winRate);

  const growthPct = calcGrowthPercent(summary);
  const badgeEl = document.getElementById('anaGrowthBadge');
  if (badgeEl) {
    badgeEl.className = 'growth-pill ' + (growthPct >= 0 ? 'positive' : 'negative');
    badgeEl.textContent = (growthPct >= 0 ? '+' : '') + growthPct.toFixed(1) + '%';
  }

  renderProfitCurveChart(
    document.getElementById('profitCurveChart'),
    trades,
    (v) => formatMoneyRaw(v, curr),
    formatShortDateLabel
  );
}

// ============================================================================
// Screen 5: Settings, Backup/Restore, About & PWA Install
// ============================================================================
function renderSettingsScreen() {
  const profile = getProfileState();
  const userNameEl = document.getElementById('settingsUsername');
  if (userNameEl) userNameEl.textContent = profile.username || '-';

  document.querySelectorAll('.currency-choice-card').forEach((card) => {
    card.classList.toggle('active', card.getAttribute('data-currency') === profile.currency);
  });

  applyTheme(profile.theme);
}

async function handleCurrencySelect(currency) {
  const user = getAuthUser();
  if (!user) return;
  const nextCurr = currency === 'IDR' ? 'IDR' : 'USD';
  const prevCurr = getProfileState().currency;
  if (nextCurr === prevCurr) return;

  updateProfileState({ currency: nextCurr });
  renderSettingsScreen();

  try {
    await updateUserPreferences(user.id, { currency: nextCurr });
    showToast('Mata uang diubah ke ' + nextCurr, 'success');
  } catch (err) {
    updateProfileState({ currency: prevCurr });
    renderSettingsScreen();
    showToast(err.message || 'Gagal menyimpan mata uang.', 'error');
  }
}

async function handleThemeToggle(isDark) {
  const user = getAuthUser();
  const nextTheme = isDark ? 'dark' : 'light';
  const prevTheme = getProfileState().theme;

  updateProfileState({ theme: nextTheme });
  applyTheme(nextTheme);

  if (!user) return;
  try {
    await updateUserPreferences(user.id, { theme: nextTheme });
  } catch (err) {
    updateProfileState({ theme: prevTheme });
    applyTheme(prevTheme);
    showToast(err.message || 'Gagal menyimpan tema.', 'error');
  }
}

function downloadFileBlob(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function openBackupModal() {
  const wrap = document.createElement('div');
  wrap.className = 'modal-action-list';

  const desc = document.createElement('p');
  desc.style.margin = '0 0 4px';
  desc.textContent = 'Ekspor seluruh riwayat trading ke file JSON (untuk cadangan penuh) atau CSV (bisa dibuka di Excel).';

  const btnJson = document.createElement('button');
  btnJson.type = 'button';
  btnJson.className = 'btn-primary-glow full-width';
  btnJson.textContent = 'Download Backup (.JSON)';
  btnJson.addEventListener('click', async () => {
    btnJson.disabled = true;
    try {
      const rows = await fetchAllTradesForBackup(getAuthUser().id);
      const payload = JSON.stringify({ app: 'PulseTrade', exportedAt: new Date().toISOString(), trades: rows }, null, 2);
      downloadFileBlob('pulsetrade-backup-' + TODAY_STR + '.json', payload, 'application/json');
      showToast('Backup JSON berhasil diunduh (' + rows.length + ' data).', 'success');
    } catch (err) {
      showToast(err.message || 'Gagal mengunduh backup.', 'error');
    } finally {
      btnJson.disabled = false;
    }
  });

  const btnCsv = document.createElement('button');
  btnCsv.type = 'button';
  btnCsv.className = 'btn-outline-glass full-width';
  btnCsv.textContent = 'Download Laporan (.CSV / Excel)';
  btnCsv.addEventListener('click', async () => {
    btnCsv.disabled = true;
    try {
      const rows = await fetchAllTradesForBackup(getAuthUser().id);
      const lines = ['Kode,Tanggal,Jam,Tipe,Nominal'];
      for (const r of rows) {
        lines.push([r.tradecode, r.tradedate, r.tradetime, r.tradetype, r.amount].join(','));
      }
      downloadFileBlob('pulsetrade-laporan-' + TODAY_STR + '.csv', lines.join('\n'), 'text/csv;charset=utf-8');
      showToast('Laporan CSV berhasil diunduh.', 'success');
    } catch (err) {
      showToast(err.message || 'Gagal mengunduh CSV.', 'error');
    } finally {
      btnCsv.disabled = false;
    }
  });

  const restoreLabel = document.createElement('label');
  restoreLabel.className = 'btn-outline-glass full-width';
  restoreLabel.style.textAlign = 'center';
  restoreLabel.style.cursor = 'pointer';
  restoreLabel.textContent = 'Pulihkan dari File (.JSON)';

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = '.json,application/json';
  fileInput.className = 'sr-only-input';
  fileInput.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.trades) ? parsed.trades : []);
      if (list.length === 0) {
        showToast('File backup tidak berisi data trading yang valid.', 'error');
        return;
      }
      restoreLabel.textContent = 'Memulihkan data...';
      const count = await importBackupTrades(getAuthUser().id, list);
      invalidateDataCaches();
      closeModal();
      showToast(count + ' data trading berhasil dipulihkan!', 'success');
      if (uiState.currentView === 'calendar') renderCalendarDashboard(true);
    } catch (err) {
      showToast(err.message || 'Gagal membaca file backup.', 'error');
      restoreLabel.textContent = 'Pulihkan dari File (.JSON)';
    }
  });

  restoreLabel.appendChild(fileInput);
  wrap.appendChild(desc);
  wrap.appendChild(btnJson);
  wrap.appendChild(btnCsv);
  wrap.appendChild(restoreLabel);
  openModal('Backup & Restore Data', wrap);
}

function openAboutModal() {
  const wrap = document.createElement('div');
  wrap.className = 'modal-action-list';

  const brandRow = document.createElement('div');
  brandRow.style.display = 'flex';
  brandRow.style.alignItems = 'center';
  brandRow.style.gap = '12px';
  brandRow.innerHTML =
    '<img src="./icons/icon-192.png" alt="PulseTrade" style="width:52px;height:52px;border-radius:14px;"/>' +
    '<div><strong style="color:var(--text-primary);font-size:16px;">PulseTrade v1.0.0</strong><div style="font-size:12px;">Track Your Trades. Understand Your Growth.</div></div>';

  const statusText = document.createElement('p');
  statusText.style.margin = '4px 0';
  statusText.textContent = 'Terhubung aman ke cloud Supabase (' + (getProfileState().username || '-') + ').';

  wrap.appendChild(brandRow);
  wrap.appendChild(statusText);

  if (uiState.deferredInstallPrompt) {
    const btnInstall = document.createElement('button');
    btnInstall.type = 'button';
    btnInstall.className = 'btn-primary-glow full-width';
    btnInstall.textContent = 'Install Aplikasi ke Perangkat (Chrome PWA)';
    btnInstall.addEventListener('click', () => {
      closeModal();
      triggerPwaInstall();
    });
    wrap.appendChild(btnInstall);
  } else {
    const pwaTip = document.createElement('p');
    pwaTip.style.margin = '0';
    pwaTip.style.fontSize = '12px';
    pwaTip.textContent = 'Tips PWA: Di Chrome, klik ikon Install di bilah alamat (atau menu titik tiga > Install PulseTrade) untuk memasang aplikasi.';
    wrap.appendChild(pwaTip);
  }

  openModal('Tentang PulseTrade', wrap);
}

// ============================================================================
// PWA Install & Service Worker
// ============================================================================
function registerPwaHooks() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    uiState.deferredInstallPrompt = e;
    const chip = document.getElementById('btnInstallHeader');
    if (chip) chip.classList.remove('hidden');
  });

  window.addEventListener('appinstalled', () => {
    uiState.deferredInstallPrompt = null;
    const chip = document.getElementById('btnInstallHeader');
    if (chip) chip.classList.add('hidden');
    showToast('PulseTrade berhasil terpasang di perangkat!', 'success');
  });
}

async function triggerPwaInstall() {
  if (!uiState.deferredInstallPrompt) return;
  uiState.deferredInstallPrompt.prompt();
  await uiState.deferredInstallPrompt.userChoice;
  uiState.deferredInstallPrompt = null;
  const chip = document.getElementById('btnInstallHeader');
  if (chip) chip.classList.add('hidden');
}

// ============================================================================
// Auth & Setup Handlers
// ============================================================================
function syncPinBoxes() {
  const input = document.getElementById('authPin');
  const boxes = document.querySelectorAll('#pinBoxes .pin-dot');
  if (!input || !boxes.length) return;
  const val = String(input.value || '').replace(/\D/g, '').slice(0, 6);
  if (input.value !== val) input.value = val;

  const isFocused = document.activeElement === input;
  boxes.forEach((dot, idx) => {
    dot.classList.toggle('filled', idx < val.length);
    dot.classList.toggle('active', isFocused && idx === Math.min(val.length, 5));
  });
}

async function handleAuthSubmit() {
  const btn = document.getElementById('btnAuthSubmit');
  const label = document.getElementById('authSubmitLabel');
  const username = String(document.getElementById('authUsername').value || '');
  const pin = String(document.getElementById('authPin').value || '');

  btn.disabled = true;
  const prevLabel = label.textContent;
  label.textContent = uiState.authMode === 'register' ? 'Mendaftarkan...' : 'Memeriksa...';

  try {
    const res = uiState.authMode === 'register'
      ? await registerWithPin(username, pin)
      : await loginWithPin(username, pin);

    setAuthUser(res.user, res.profile);
    applyTheme(res.profile.theme);
    showToast('Selamat datang, ' + res.profile.username + '!', 'success');
    switchView('calendar');
    await renderCalendarDashboard(true);
  } catch (err) {
    showToast(err.message || 'Gagal masuk akun.', 'error');
  } finally {
    btn.disabled = false;
    label.textContent = prevLabel;
  }
}

async function handleSetupSubmit() {
  const btn = document.getElementById('btnSaveSetup');
  const url = String(document.getElementById('setupUrl').value || '').trim();
  const key = String(document.getElementById('setupKey').value || '').trim();

  if (!url.startsWith('https://') || key.length < 20) {
    showToast('Periksa kembali URL dan Anon Key Supabase Anda.', 'error');
    return;
  }

  btn.disabled = true;
  try {
    saveSupabaseConfig(url, key);
    initSupabaseClient();
    showToast('Koneksi Supabase tersimpan!', 'success');
    switchView('auth');
  } catch (err) {
    showToast(err.message || 'Gagal menghubungkan Supabase.', 'error');
  } finally {
    btn.disabled = false;
  }
}

// ============================================================================
// Event Binding & Bootstrapping
// ============================================================================
function bindEvents() {
  // Setup Supabase
  document.getElementById('setupForm').addEventListener('submit', handleSetupSubmit);
  document.getElementById('btnResetSupabase').addEventListener('click', () => {
    clearSupabaseConfig();
    resetAllCache();
    switchView('setup');
  });

  // Auth Tabs & PIN
  document.querySelectorAll('[data-auth-mode]').forEach((tab) => {
    tab.addEventListener('click', () => {
      uiState.authMode = tab.getAttribute('data-auth-mode');
      document.querySelectorAll('[data-auth-mode]').forEach((t) => t.classList.toggle('active', t === tab));
      document.getElementById('authSubmitLabel').textContent =
        uiState.authMode === 'register' ? 'Buat Akun Baru' : 'Masuk ke Jurnal';
    });
  });

  const pinInput = document.getElementById('authPin');
  const pinBoxes = document.getElementById('pinBoxes');
  if (pinBoxes && pinInput) {
    pinBoxes.addEventListener('click', () => pinInput.focus());
    pinInput.addEventListener('input', syncPinBoxes);
    pinInput.addEventListener('focus', syncPinBoxes);
    pinInput.addEventListener('blur', syncPinBoxes);
  }
  document.getElementById('authForm').addEventListener('submit', handleAuthSubmit);

  // Header Actions
  document.getElementById('btnInstallHeader').addEventListener('click', triggerPwaInstall);
  document.getElementById('btnOpenSettings').addEventListener('click', () => {
    renderSettingsScreen();
    switchView('settings');
  });

  document.getElementById('btnRefreshData').addEventListener('click', async () => {
    const btn = document.getElementById('btnRefreshData');
    btn.classList.add('spinning');
    btn.disabled = true;
    try {
      invalidateDataCaches();
      await renderCalendarDashboard(true);
      showToast('Data tersinkron dengan cloud.', 'success');
    } catch (err) {
      showToast(err.message || 'Gagal sinkronisasi.', 'error');
    } finally {
      btn.classList.remove('spinning');
      btn.disabled = false;
    }
  });

  // Calendar Period Tabs
  document.querySelectorAll('#calendarPeriodTabs .pill-tab').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const period = btn.getAttribute('data-period');
      uiState.calPeriod = period;
      document.querySelectorAll('#calendarPeriodTabs .pill-tab').forEach((b) => b.classList.toggle('active', b === btn));
      positionTabSlider(document.getElementById('calendarPeriodTabs'), document.getElementById('calendarTabSlider'));
      try {
        await renderCalendarDashboard();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Calendar Month Prev/Next
  document.getElementById('btnPrevMonth').addEventListener('click', async () => {
    if (uiState.calMonth === 0) {
      uiState.calMonth = 11;
      uiState.calYear -= 1;
    } else {
      uiState.calMonth -= 1;
    }
    try {
      await renderCalendarDashboard();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('btnNextMonth').addEventListener('click', async () => {
    if (uiState.calMonth === 11) {
      uiState.calMonth = 0;
      uiState.calYear += 1;
    } else {
      uiState.calMonth += 1;
    }
    try {
      await renderCalendarDashboard();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Calendar Grid Delegation (Safe event binding)
  document.getElementById('calendarGrid').addEventListener('click', (e) => {
    const dayBtn = e.target.closest('.cal-day');
    if (!dayBtn) return;
    const dateStr = dayBtn.getAttribute('data-date');
    if (dateStr) {
      openDailyDetail(dateStr).catch((err) => showToast(err.message, 'error'));
    }
  });

  // Daily Detail Actions
  document.getElementById('btnDailyBack').addEventListener('click', () => {
    switchView('calendar');
    renderCalendarDashboard().catch(() => {});
  });

  const dailyJumpInput = document.getElementById('dailyJumpInput');
  document.getElementById('btnDailyJumpDate').addEventListener('click', () => {
    if (dailyJumpInput && dailyJumpInput.showPicker) {
      dailyJumpInput.showPicker();
    } else if (dailyJumpInput) {
      dailyJumpInput.click();
    }
  });
  dailyJumpInput.addEventListener('change', (e) => {
    if (e.target.value) {
      openDailyDetail(e.target.value).catch((err) => showToast(err.message, 'error'));
    }
  });

  document.getElementById('dailyTradeList').addEventListener('click', (e) => {
    const kebab = e.target.closest('[data-action="kebab"]');
    if (!kebab) return;
    const tradeId = kebab.getAttribute('data-id');
    if (tradeId) openTradeActionMenu(tradeId);
  });

  document.getElementById('btnLoadMoreDaily').addEventListener('click', loadMoreDailyTrades);
  document.getElementById('btnDailyAddTrade').addEventListener('click', () => openAddOrEditTrade(null));

  // Add / Edit Trade Form
  document.getElementById('btnAddBack').addEventListener('click', () => {
    if (uiState.previousView === 'daily') {
      openDailyDetail(uiState.selectedDate).catch(() => switchView('calendar'));
    } else if (uiState.previousView === 'analytics') {
      switchView('analytics');
      renderAnalyticsScreen().catch(() => {});
    } else {
      switchView('calendar');
      renderCalendarDashboard().catch(() => {});
    }
  });

  document.getElementById('btnTypeProfit').addEventListener('click', () => setTradeTypeChoice('profit'));
  document.getElementById('btnTypeLoss').addEventListener('click', () => setTradeTypeChoice('loss'));
  document.getElementById('tradeDateInput').addEventListener('change', updateTradeDateDisplay);
  document.getElementById('tradeForm').addEventListener('submit', handleSaveTradeSubmit);

  // Success Screen
  document.getElementById('btnSuccessHome').addEventListener('click', () => {
    switchView('calendar');
    renderCalendarDashboard().catch(() => {});
  });

  // Analytics Screen
  document.getElementById('btnAnalyticsBack').addEventListener('click', () => {
    switchView('calendar');
    renderCalendarDashboard().catch(() => {});
  });
  document.getElementById('btnAnalyticsToCal').addEventListener('click', () => {
    switchView('calendar');
    renderCalendarDashboard().catch(() => {});
  });

  document.querySelectorAll('#analyticsPeriodTabs .pill-tab').forEach((btn) => {
    btn.addEventListener('click', async () => {
      uiState.anaPeriod = btn.getAttribute('data-aperiod');
      document.querySelectorAll('#analyticsPeriodTabs .pill-tab').forEach((b) => b.classList.toggle('active', b === btn));
      positionTabSlider(document.getElementById('analyticsPeriodTabs'), document.getElementById('analyticsTabSlider'));
      try {
        await renderAnalyticsScreen();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Settings Screen
  document.getElementById('btnSettingsBack').addEventListener('click', () => {
    switchView('calendar');
    renderCalendarDashboard().catch(() => {});
  });

  document.querySelectorAll('.currency-choice-card').forEach((card) => {
    card.addEventListener('click', () => handleCurrencySelect(card.getAttribute('data-currency')));
  });

  document.getElementById('themeToggleInput').addEventListener('change', (e) => {
    handleThemeToggle(e.target.checked);
  });

  document.getElementById('btnOpenBackup').addEventListener('click', openBackupModal);
  document.getElementById('btnOpenAbout').addEventListener('click', openAboutModal);

  document.getElementById('btnLogout').addEventListener('click', async () => {
    await logoutAccount();
    resetAllCache();
    applyTheme('dark');
    document.getElementById('authPin').value = '';
    syncPinBoxes();
    switchView('auth');
    showToast('Anda telah keluar dari akun.', 'info');
  });

  // Bottom Navigation
  document.querySelectorAll('#bottomNav .nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-nav');
      switchView(target);
      if (target === 'calendar') {
        renderCalendarDashboard().catch((err) => showToast(err.message, 'error'));
      } else if (target === 'analytics') {
        renderAnalyticsScreen().catch((err) => showToast(err.message, 'error'));
      }
    });
  });

  document.getElementById('btnNavAdd').addEventListener('click', () => openAddOrEditTrade(null));

  // Modal Close
  document.getElementById('btnCloseModal').addEventListener('click', closeModal);
  document.getElementById('customModalBackdrop').addEventListener('click', (e) => {
    if (e.target.id === 'customModalBackdrop') closeModal();
  });

  window.addEventListener('resize', () => {
    if (uiState.currentView === 'calendar') {
      positionTabSlider(document.getElementById('calendarPeriodTabs'), document.getElementById('calendarTabSlider'));
    } else if (uiState.currentView === 'analytics') {
      positionTabSlider(document.getElementById('analyticsPeriodTabs'), document.getElementById('analyticsTabSlider'));
    }
  });
}

async function bootstrapApp() {
  registerPwaHooks();
  bindEvents();

  const cfg = getSupabaseConfig();
  if (!cfg.isConfigured) {
    switchView('setup');
    return;
  }

  try {
    const session = await getCurrentSessionUser();
    if (!session) {
      switchView('auth');
      return;
    }

    setAuthUser(session.user, session.profile);
    applyTheme(session.profile.theme);
    switchView('calendar');
    await renderCalendarDashboard();
  } catch (err) {
    showToast(err.message || 'Gagal memuat sesi awal.', 'error');
    switchView('auth');
  }
}

document.addEventListener('DOMContentLoaded', bootstrapApp);
