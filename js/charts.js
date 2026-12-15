// Renderer Grafik SVG Animasi & Interaktif (Sparkline, Donut, Kurva Profit)

function buildSmoothSvgPath(points) {
  if (points.length === 0) return '';
  if (points.length === 1) return 'M ' + points[0].x + ' ' + points[0].y;

  let d = 'M ' + points[0].x.toFixed(2) + ' ' + points[0].y.toFixed(2);
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i === 0 ? i : i - 1];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2 < points.length ? i + 2 : i + 1];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    d += ' C ' + cp1x.toFixed(2) + ' ' + cp1y.toFixed(2) + ', ' + cp2x.toFixed(2) + ' ' + cp2y.toFixed(2) + ', ' + p2.x.toFixed(2) + ' ' + p2.y.toFixed(2);
  }
  return d;
}

export function renderSparkline(container, trades, isPositive) {
  if (!container) return;
  const strokeColor = isPositive ? '#34D399' : '#FB7185';
  const uid = 'sp_' + Math.random().toString(36).slice(2, 8);

  // Bangun seri kumulatif singkat (minimal 2 titik)
  let series = [];
  if (!trades || trades.length === 0) {
    series = isPositive ? [10, 14, 12, 18, 17, 24] : [20, 18, 19, 14, 15, 10];
  } else {
    let running = 0;
    series.push(0);
    for (const t of trades) {
      running += t.tradetype === 'profit' ? Number(t.amount) : -Number(t.amount);
      series.push(running);
    }
    if (series.length === 2) {
      series.splice(1, 0, series[1] * 0.45);
    }
  }

  const w = 96;
  const h = 48;
  const padX = 5;
  const padY = 8;
  const minVal = Math.min(...series);
  const maxVal = Math.max(...series);
  const span = maxVal - minVal || 1;

  const pts = series.map((val, idx) => ({
    x: padX + (idx / (series.length - 1)) * (w - padX * 2),
    y: h - padY - ((val - minVal) / span) * (h - padY * 2)
  }));

  const pathD = buildSmoothSvgPath(pts);
  const lastPt = pts[pts.length - 1];
  const areaD = pathD + ' L ' + lastPt.x.toFixed(2) + ' ' + h + ' L ' + pts[0].x.toFixed(2) + ' ' + h + ' Z';

  container.innerHTML =
    '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="100%" fill="none">' +
      '<defs>' +
        '<linearGradient id="' + uid + '_fill" x1="0" y1="0" x2="0" y2="1">' +
          '<stop offset="0%" stop-color="' + strokeColor + '" stop-opacity="0.35"/>' +
          '<stop offset="100%" stop-color="' + strokeColor + '" stop-opacity="0"/>' +
        '</linearGradient>' +
        '<filter id="' + uid + '_glow" x="-30%" y="-30%" width="160%" height="160%">' +
          '<feGaussianBlur stdDeviation="2.2" result="blur"/>' +
          '<feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>' +
        '</filter>' +
      '</defs>' +
      '<path d="' + areaD + '" fill="url(#' + uid + '_fill)"/>' +
      '<path d="' + pathD + '" stroke="' + strokeColor + '" stroke-width="2.4" stroke-linecap="round" filter="url(#' + uid + '_glow)" class="svg-draw-path"/>' +
      '<circle cx="' + lastPt.x.toFixed(2) + '" cy="' + lastPt.y.toFixed(2) + '" r="3.5" fill="' + strokeColor + '"/>' +
    '</svg>';
}

export function renderWinRateDonut(container, winRate) {
  if (!container) return;
  const pct = Math.max(0, Math.min(100, Number(winRate || 0)));
  const r = 14;
  const circ = 2 * Math.PI * r;
  const offset = circ - (pct / 100) * circ;

  container.innerHTML =
    '<svg viewBox="0 0 38 38" width="38" height="38">' +
      '<circle cx="19" cy="19" r="' + r + '" fill="none" stroke="rgba(148,163,184,0.22)" stroke-width="4.5"/>' +
      '<circle cx="19" cy="19" r="' + r + '" fill="none" stroke="#8B5CF6" stroke-width="4.5" stroke-linecap="round" ' +
        'stroke-dasharray="' + circ.toFixed(2) + '" stroke-dashoffset="' + offset.toFixed(2) + '" ' +
        'transform="rotate(-90 19 19)" style="transition: stroke-dashoffset 0.7s ease;"/>' +
    '</svg>';
}

export function renderProfitCurveChart(container, trades, formatCurrencyFn, formatShortDateFn) {
  if (!container) return;

  if (!trades || trades.length === 0) {
    container.innerHTML =
      '<div class="empty-state-box" style="padding: 28px 12px;">' +
        '<p style="margin:0;font-size:13px;">Belum ada data transaksi pada periode ini untuk digambarkan.</p>' +
      '</div>';
    return;
  }

  // Agregasi harian kumulatif
  const dailyMap = new Map();
  for (const t of trades) {
    const key = String(t.tradedate);
    const delta = t.tradetype === 'profit' ? Number(t.amount) : -Number(t.amount);
    dailyMap.set(key, (dailyMap.get(key) || 0) + delta);
  }

  const sortedDates = Array.from(dailyMap.keys()).sort();
  let cumulative = 0;
  const dataPoints = sortedDates.map((d) => {
    cumulative += dailyMap.get(d);
    return { date: d, value: cumulative };
  });

  if (dataPoints.length === 1) {
    dataPoints.unshift({ date: dataPoints[0].date, value: 0 });
  }

  const w = 360;
  const h = 190;
  const padL = 16;
  const padR = 16;
  const padT = 22;
  const padB = 30;

  const vals = dataPoints.map((p) => p.value);
  const minVal = Math.min(0, ...vals);
  const maxVal = Math.max(0, ...vals);
  const range = maxVal - minVal || 1;

  const pts = dataPoints.map((p, idx) => ({
    x: padL + (idx / (dataPoints.length - 1)) * (w - padL - padR),
    y: h - padB - ((p.value - minVal) / range) * (h - padT - padB),
    date: p.date,
    value: p.value
  }));

  const pathD = buildSmoothSvgPath(pts);
  const areaD = pathD + ' L ' + pts[pts.length - 1].x.toFixed(2) + ' ' + (h - padB) + ' L ' + pts[0].x.toFixed(2) + ' ' + (h - padB) + ' Z';
  const uid = 'curve_' + Math.random().toString(36).slice(2, 8);

  // Tentukan label sumbu X (maks 4 label agar rapi tanpa menumpuk)
  const labelIndices = [];
  if (pts.length <= 4) {
    for (let i = 0; i < pts.length; i++) labelIndices.push(i);
  } else {
    labelIndices.push(0, Math.floor(pts.length / 3), Math.floor((pts.length * 2) / 3), pts.length - 1);
  }

  const gridLines = [0.2, 0.55, 0.9].map((ratio) => {
    const gy = padT + ratio * (h - padT - padB);
    return '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + gy.toFixed(1) + '" stroke="rgba(148,163,184,0.14)" stroke-dasharray="4 4"/>';
  }).join('');

  const xLabels = labelIndices.map((idx) => {
    const pt = pts[idx];
    const anchor = idx === 0 ? 'start' : idx === pts.length - 1 ? 'end' : 'middle';
    return '<text x="' + pt.x.toFixed(1) + '" y="' + (h - 8) + '" text-anchor="' + anchor + '" fill="currentColor" opacity="0.55" font-size="10.5" font-weight="600">' + formatShortDateFn(pt.date) + '</text>';
  }).join('');

  const dotsHtml = pts.map((pt, idx) => {
    return '<circle class="chart-node-dot" data-idx="' + idx + '" cx="' + pt.x.toFixed(2) + '" cy="' + pt.y.toFixed(2) + '" r="4.5" fill="#A78BFA" stroke="#FFFFFF" stroke-width="1.6" style="cursor:pointer;"/>';
  }).join('');

  container.innerHTML =
    '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="190" style="overflow:visible;">' +
      '<defs>' +
        '<linearGradient id="' + uid + '_line" x1="0" y1="0" x2="1" y2="0">' +
          '<stop offset="0%" stop-color="#6366F1"/>' +
          '<stop offset="100%" stop-color="#A78BFA"/>' +
        '</linearGradient>' +
        '<linearGradient id="' + uid + '_area" x1="0" y1="0" x2="0" y2="1">' +
          '<stop offset="0%" stop-color="#8B5CF6" stop-opacity="0.38"/>' +
          '<stop offset="100%" stop-color="#6366F1" stop-opacity="0"/>' +
        '</linearGradient>' +
      '</defs>' +
      gridLines +
      '<path d="' + areaD + '" fill="url(#' + uid + '_area)"/>' +
      '<path d="' + pathD + '" fill="none" stroke="url(#' + uid + '_line)" stroke-width="3" stroke-linecap="round" class="svg-draw-path"/>' +
      dotsHtml +
      xLabels +
    '</svg>' +
    '<div class="chart-tooltip hidden" id="chartTooltipEl"></div>';

  const tooltip = container.querySelector('#chartTooltipEl');
  const dots = container.querySelectorAll('.chart-node-dot');

  const showTip = (dotEl) => {
    const idx = Number(dotEl.getAttribute('data-idx'));
    const pt = pts[idx];
    if (!pt || !tooltip) return;
    const sign = pt.value >= 0 ? '+' : '-';
    tooltip.textContent = formatShortDateFn(pt.date) + ': ' + sign + formatCurrencyFn(Math.abs(pt.value));
    tooltip.style.left = ((pt.x / w) * 100).toFixed(2) + '%';
    tooltip.style.top = ((pt.y / h) * 100).toFixed(2) + '%';
    tooltip.classList.remove('hidden');
  };

  dots.forEach((dot) => {
    dot.addEventListener('mouseenter', () => showTip(dot));
    dot.addEventListener('click', () => showTip(dot));
    dot.addEventListener('mouseleave', () => {
      if (tooltip) tooltip.classList.add('hidden');
    });
  });
}
