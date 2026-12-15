// Client-Side In-Memory Caching & Optimistic UI Store

const cacheState = {
  user: null,
  profile: {
    username: '',
    currency: 'USD',
    theme: 'dark'
  },
  periodBuckets: new Map(), // key: "monthly:2026-12" | "weekly:2026-12-15" | ...
  calendarMonths: new Map(), // key: "2026-12" -> array of trades in that month
  dailyLists: new Map() // key: "2026-12-15" -> { items: [], hasMore: bool, offset: num }
};

export function resetAllCache() {
  cacheState.user = null;
  cacheState.profile = { username: '', currency: 'USD', theme: 'dark' };
  cacheState.periodBuckets.clear();
  cacheState.calendarMonths.clear();
  cacheState.dailyLists.clear();
}

export function setAuthUser(user, profile) {
  cacheState.user = user || null;
  if (profile) {
    cacheState.profile = {
      username: String(profile.username || ''),
      currency: profile.currency === 'IDR' ? 'IDR' : 'USD',
      theme: profile.theme === 'light' ? 'light' : 'dark'
    };
  }
}

export function getAuthUser() {
  return cacheState.user;
}

export function getProfileState() {
  return { ...cacheState.profile };
}

export function updateProfileState(partial) {
  cacheState.profile = {
    ...cacheState.profile,
    ...partial
  };
}

export function getPeriodCache(key) {
  return cacheState.periodBuckets.get(key) || null;
}

export function setPeriodCache(key, data) {
  cacheState.periodBuckets.set(key, data);
}

export function getCalendarMonthCache(ymKey) {
  return cacheState.calendarMonths.get(ymKey) || null;
}

export function setCalendarMonthCache(ymKey, trades) {
  cacheState.calendarMonths.set(ymKey, trades);
}

export function getDailyCache(dateStr) {
  return cacheState.dailyLists.get(dateStr) || null;
}

export function setDailyCache(dateStr, payload) {
  cacheState.dailyLists.set(dateStr, payload);
}

// Optimistic UI Mutation + Cache Invalidation
export function applyOptimisticCreate(newTrade) {
  const dateStr = String(newTrade.tradedate);
  const ymKey = dateStr.slice(0, 7);

  // Update calendar month cache jika sudah ada di memori
  const monthList = cacheState.calendarMonths.get(ymKey);
  if (monthList) {
    cacheState.calendarMonths.set(ymKey, [newTrade, ...monthList]);
  }

  // Update daily list cache jika sedang dibuka/tersimpan
  const daily = cacheState.dailyLists.get(dateStr);
  if (daily) {
    cacheState.dailyLists.set(dateStr, {
      ...daily,
      items: [newTrade, ...daily.items]
    });
  }

  // Invalidate period aggregate buckets agar direfresh bersih sesuai filter
  cacheState.periodBuckets.clear();
}

export function applyOptimisticUpdate(updatedTrade, oldDateStr) {
  const newDateStr = String(updatedTrade.tradedate);
  const oldYm = String(oldDateStr || newDateStr).slice(0, 7);
  const newYm = newDateStr.slice(0, 7);

  // Hapus dari bulan lama & sisipkan ke bulan baru jika berbeda
  if (oldYm !== newYm) {
    const oldMonthList = cacheState.calendarMonths.get(oldYm);
    if (oldMonthList) {
      cacheState.calendarMonths.set(oldYm, oldMonthList.filter((t) => t.id !== updatedTrade.id));
    }
    const newMonthList = cacheState.calendarMonths.get(newYm);
    if (newMonthList) {
      cacheState.calendarMonths.set(newYm, [updatedTrade, ...newMonthList]);
    }
  } else {
    const monthList = cacheState.calendarMonths.get(newYm);
    if (monthList) {
      cacheState.calendarMonths.set(
        newYm,
        monthList.map((t) => (t.id === updatedTrade.id ? updatedTrade : t))
      );
    }
  }

  // Perbarui daily cache
  if (oldDateStr && oldDateStr !== newDateStr) {
    const oldDaily = cacheState.dailyLists.get(oldDateStr);
    if (oldDaily) {
      cacheState.dailyLists.set(oldDateStr, {
        ...oldDaily,
        items: oldDaily.items.filter((t) => t.id !== updatedTrade.id)
      });
    }
    cacheState.dailyLists.delete(newDateStr);
  } else {
    const daily = cacheState.dailyLists.get(newDateStr);
    if (daily) {
      cacheState.dailyLists.set(newDateStr, {
        ...daily,
        items: daily.items.map((t) => (t.id === updatedTrade.id ? updatedTrade : t))
      });
    }
  }

  cacheState.periodBuckets.clear();
}

export function applyOptimisticDelete(tradeId, dateStr) {
  const ymKey = String(dateStr).slice(0, 7);
  const monthList = cacheState.calendarMonths.get(ymKey);
  if (monthList) {
    cacheState.calendarMonths.set(ymKey, monthList.filter((t) => t.id !== tradeId));
  }

  const daily = cacheState.dailyLists.get(dateStr);
  if (daily) {
    cacheState.dailyLists.set(dateStr, {
      ...daily,
      items: daily.items.filter((t) => t.id !== tradeId)
    });
  }

  cacheState.periodBuckets.clear();
}

export function invalidateDataCaches() {
  cacheState.periodBuckets.clear();
  cacheState.calendarMonths.clear();
  cacheState.dailyLists.clear();
}
