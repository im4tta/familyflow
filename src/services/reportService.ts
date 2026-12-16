import type { TranslateFn } from '@shared/types';
import type { ChildSummary, GrowthRow, UtilityRow } from './reportData';

type Point = { name: string; value: number };

interface ReportData {
  title: string;
  dateRange: string;
  lang: 'en' | 'km';
  t: TranslateFn;
  kpis: { label: string; value: string }[];
  expenseByMonth: Point[];
  categories: Point[];
  vaccineStatus: Point[];
  healthByType: Point[];
  illnessByMonth: Point[];
  children: ChildSummary[];
  growth: GrowthRow[];
  utilities: { type: UtilityRow['type']; count: number; spend: number; usage: number }[];
  expenseTable: { date: string; title: string; category: string; amount: string }[];
  healthTable: { date: string; title: string; type: string; status: string }[];
}

/** Everything that reaches the page goes through this; titles and notes are free text typed by family members. */
const esc = (v: unknown): string =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const PALETTE = ['#C1502E', '#C99A4A', '#57705A', '#2B3A67', '#8B5CF6', '#06B6D4', '#E11D48', '#64748B'];

const barChart = (points: Point[], prefix = '$'): string => {
  if (!points.length) return '';
  const w = 680;
  const h = 170;
  const pad = { l: 8, r: 8, t: 18, b: 24 };
  const max = Math.max(...points.map((p) => p.value), 1);
  const slot = (w - pad.l - pad.r) / points.length;
  const bar = Math.min(44, slot * 0.64);
  const bars = points
    .map((p, i) => {
      const bh = ((h - pad.t - pad.b) * p.value) / max;
      const x = pad.l + slot * i + (slot - bar) / 2;
      const y = h - pad.b - bh;
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bar.toFixed(1)}" height="${Math.max(bh, 0.5).toFixed(1)}" rx="3" fill="#C1502E"/>
        <text x="${(x + bar / 2).toFixed(1)}" y="${(y - 5).toFixed(1)}" text-anchor="middle" class="v">${prefix}${Math.round(p.value)}</text>
        <text x="${(x + bar / 2).toFixed(1)}" y="${h - 8}" text-anchor="middle" class="l">${esc(p.name.slice(2))}</text>`;
    })
    .join('');
  return `<svg viewBox="0 0 ${w} ${h}" role="img">${bars}<line x1="${pad.l}" x2="${w - pad.r}" y1="${h - pad.b}" y2="${h - pad.b}" stroke="#CBD5E1"/></svg>`;
};

const lineChart = (points: Point[]): string => {
  if (!points.length) return '';
  const w = 680;
  const h = 130;
  const max = Math.max(...points.map((p) => p.value), 1);
  const step = points.length > 1 ? (w - 40) / (points.length - 1) : 0;
  const xy = points.map((p, i) => [20 + i * step, h - 26 - ((h - 46) * p.value) / max] as const);
  const dots = xy
    .map(
      ([x, y], i) =>
        `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.5" fill="#C99A4A"/><text x="${x.toFixed(1)}" y="${h - 8}" text-anchor="middle" class="l">${esc(points[i].name.slice(2))}</text><text x="${x.toFixed(1)}" y="${(y - 8).toFixed(1)}" text-anchor="middle" class="v">${points[i].value}</text>`,
    )
    .join('');
  return `<svg viewBox="0 0 ${w} ${h}" role="img"><polyline fill="none" stroke="#C99A4A" stroke-width="2.5" points="${xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')}"/>${dots}</svg>`;
};

const donut = (points: Point[]): string => {
  const slices = points.filter((p) => p.value > 0);
  const total = slices.reduce((s, p) => s + p.value, 0);
  if (!total) return '';
  const r = 44;
  const c = 2 * Math.PI * r;
  let offset = 0;
  const rings = slices
    .map((p, i) => {
      const len = (p.value / total) * c;
      const ring = `<circle r="${r}" cx="60" cy="60" fill="none" stroke="${PALETTE[i % PALETTE.length]}" stroke-width="22" stroke-dasharray="${len.toFixed(2)} ${(c - len).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 60 60)"/>`;
      offset += len;
      return ring;
    })
    .join('');
  const legend = slices
    .map(
      (p, i) =>
        `<li><i style="background:${PALETTE[i % PALETTE.length]}"></i>${esc(p.name)} <b>${p.value}</b> <span>${Math.round((p.value / total) * 100)}%</span></li>`,
    )
    .join('');
  return `<div class="donut"><svg viewBox="0 0 120 120" role="img">${rings}</svg><ul>${legend}</ul></div>`;
};

const hBars = (points: Point[], prefix = '$'): string => {
  const max = Math.max(...points.map((p) => p.value), 1);
  return `<ul class="hbars">${points.map((p, i) => `<li><span>${esc(p.name)}</span><em><i style="width:${((p.value / max) * 100).toFixed(1)}%;background:${PALETTE[i % PALETTE.length]}"></i></em><b>${prefix}${p.value.toFixed(0)}</b></li>`).join('')}</ul>`;
};

const table = (head: string[], rows: (string | number)[][], right: number[] = []): string =>
  rows.length
    ? `<table><thead><tr>${head.map((h, i) => `<th${right.includes(i) ? ' class="r"' : ''}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td${right.includes(i) ? ' class="r"' : ''}>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    : '';

const section = (title: string, body: string) => (body ? `<section><h2>${esc(title)}</h2>${body}</section>` : '');

export const renderReport = (d: ReportData): string => {
  const { t } = d;
  const vaccineBlock = d.children
    .filter((c) => c.vaccines)
    .map((c) => {
      const v = c.vaccines!;
      return `<div class="child"><div class="childhead"><strong>${esc(c.child.name)}</strong><span>${v.done}/${v.total} · ${v.percent}%</span></div><div class="meter"><i style="width:${v.percent}%"></i></div>${v.overdue.length ? `<p class="warn">${esc(t('overdueVaccines'))}: ${esc(v.overdue.map((x) => t(x.name)).join(', '))}</p>` : ''}</div>`;
    })
    .join('');

  const growthBlock = table(
    [
      t('date'),
      t('months'),
      `${t('height')} (cm)`,
      `${t('weight')} (kg)`,
      `${t('head')} (cm)`,
      `${t('whoMedian')} ${t('height')}`,
      `${t('whoMedian')} ${t('weight')}`,
    ],
    d.growth
      .slice(-8)
      .map(({ record: g, who }) => [
        g.date,
        g.ageMonths,
        g.heightCm,
        g.weightKg,
        g.headCircumferenceCm || '',
        who ? who.height.toFixed(1) : '',
        who ? who.weight.toFixed(1) : '',
      ]),
    [1, 2, 3, 4, 5, 6],
  );

  const utilityBlock = table(
    [t('utilities'), t('records'), 'Σ', t('totalSpent')],
    d.utilities
      .filter((u) => u.count)
      .map((u) => [
        t(u.type.toLowerCase()),
        u.count,
        u.type === 'Gas' ? `${u.usage.toFixed(1)} L` : u.type === 'Water' ? `${u.usage.toFixed(1)} m³` : `${u.usage.toFixed(0)} kWh`,
        `$${u.spend.toFixed(2)}`,
      ]),
    [1, 2, 3],
  );

  // Letter-spacing pulls apart the stacked consonants and vowel signs Khmer is built from, so it is only used for Latin text.
  const tracking = d.lang === 'km' ? '0' : '.04em';
  const css = `
    @page { size: A4; margin: 14mm 12mm; }
    * { box-sizing: border-box; }
    body { margin: 0; color: #14171F; background: #fff; font: 11px/1.5 'Inter', 'Kantumruy Pro', system-ui, 'Noto Sans Khmer', sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .bar { position: sticky; top: 0; z-index: 5; display: flex; gap: 12px; align-items: center; justify-content: space-between; padding: 10px 16px; background: #14171F; color: #fff; }
    .bar button { font: inherit; font-weight: 700; padding: 9px 16px; border-radius: 999px; border: 0; background: #C1502E; color: #fff; cursor: pointer; }
    .bar span { opacity: .75; font-size: 11px; }
    main { max-width: 190mm; margin: 0 auto; padding: 14px 16px 28px; }
    header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 3px solid #C1502E; padding-bottom: 8px; margin-bottom: 14px; }
    h1 { margin: 0; font: 700 22px 'Inter', 'Kantumruy Pro', system-ui, sans-serif; letter-spacing: -0.02em; }
    header p { margin: 2px 0 0; color: #64748B; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 6px; }
    .kpi { border: 1px solid #E2E8F0; border-radius: 10px; padding: 9px 11px; } .kpi b { display: block; font-size: 17px; } .kpi span { color: #64748B; font-size: 9.5px; text-transform: uppercase; letter-spacing: ${tracking}; }
    section { margin-top: 16px; break-inside: avoid-page; } h2 { font-size: 12.5px; margin: 0 0 6px; padding-bottom: 3px; border-bottom: 1px solid #E2E8F0; }
    svg { width: 100%; height: auto; display: block; } svg .v { font-size: 9px; fill: #14171F; font-weight: 700; } svg .l { font-size: 8.5px; fill: #64748B; }
    .two { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
    .donut { display: flex; align-items: center; gap: 12px; } .donut svg { width: 96px; flex: none; } .donut ul, .hbars { list-style: none; margin: 0; padding: 0; } .donut li { display: flex; align-items: center; gap: 6px; margin: 2px 0; } .donut i { width: 9px; height: 9px; border-radius: 2px; flex: none; } .donut span { color: #94A3B8; }
    .hbars li { display: grid; grid-template-columns: 90px 1fr 56px; gap: 8px; align-items: center; margin: 4px 0; } .hbars em { height: 8px; background: #F1F5F9; border-radius: 4px; overflow: hidden; } .hbars i { display: block; height: 100%; } .hbars b { text-align: right; }
    .child { margin: 6px 0 10px; } .childhead { display: flex; justify-content: space-between; } .meter { height: 7px; background: #F1F5F9; border-radius: 4px; overflow: hidden; margin: 4px 0; } .meter i { display: block; height: 100%; background: #57705A; } .warn { color: #B45309; margin: 2px 0; }
    table { width: 100%; border-collapse: collapse; } th { text-align: left; font-size: 9px; color: #64748B; text-transform: uppercase; letter-spacing: ${tracking}; border-bottom: 1px solid #CBD5E1; padding: 4px 6px; } td { padding: 4px 6px; border-bottom: 1px solid #F1F5F9; vertical-align: top; } .r { text-align: right; } tr { break-inside: avoid; } thead { display: table-header-group; }
    footer { margin-top: 20px; color: #94A3B8; font-size: 9px; text-align: center; }
    @media print { .bar { display: none; } main { padding: 0; max-width: none; } }
    @media (max-width: 560px) { .kpis { grid-template-columns: repeat(2, 1fr); } .two { grid-template-columns: 1fr; } }
  `;

  return `<!doctype html><html lang="${d.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(d.title)} ${esc(d.dateRange)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=Kantumruy+Pro:wght@400;600;700&display=swap" rel="stylesheet">
<style>${css}</style></head><body>
<div class="bar"><span>${esc(t('reportHint'))}</span><button type="button" id="print-report">${esc(t('printReportButton'))}</button></div>
<main>
<header><div><h1>${esc(d.title)}</h1><p>${esc(d.dateRange)}</p></div><p>${esc(t('generatedOn'))} ${esc(new Date().toLocaleDateString(d.lang === 'km' ? 'km-KH' : 'en-GB', { year: 'numeric', month: 'long', day: 'numeric' }))}</p></header>
<div class="kpis">${d.kpis.map((k) => `<div class="kpi"><b>${esc(k.value)}</b><span>${esc(k.label)}</span></div>`).join('')}</div>
${section(t('monthlyExpenses'), barChart(d.expenseByMonth))}
<div class="two">${section(t('spendByCategory'), d.categories.length ? hBars(d.categories) : '')}${section(t('vaccineProgress'), vaccineBlock || donut(d.vaccineStatus))}</div>
<div class="two">${section(t('healthBreakdown'), donut(d.healthByType))}${section(t('illnessFrequency'), lineChart(d.illnessByMonth))}</div>
${section(t('growthCharts'), growthBlock)}
${section(t('utilities'), utilityBlock)}
${section(
  t('expenseLog'),
  table(
    [t('date'), t('title'), t('category'), t('amount')],
    d.expenseTable.map((e) => [e.date, e.title, e.category, e.amount]),
    [3],
  ),
)}
${section(
  t('healthLog'),
  table(
    [t('date'), t('title'), t('category'), t('status')],
    d.healthTable.map((h) => [h.date, h.title, h.type, h.status]),
  ),
)}
<footer>FamilyFlow</footer>
</main></body></html>`;
};

/**
 * Opens the report in a new tab. The tab must be opened inside the tap handler (before any await), otherwise browsers
 * block it as a pop-up; the caller passes it in once the report is ready.
 */
export const showReport = (win: Window, html: string) => {
  win.document.open();
  win.document.write(html);
  win.document.close();
  // Wired from here, not with an inline onclick: the page's Content-Security-Policy does not allow inline scripts.
  win.document.getElementById('print-report')?.addEventListener('click', () => win.print());
};
