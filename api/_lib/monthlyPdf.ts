import { phnomPenhDate, toISODate } from '../../shared/dates.js';
import { previousMonth } from '../../shared/monthlyReport.js';
import type { Lang } from './botCommon.js';
import type { Db } from './db.js';
import { fileHeaders, HttpError, type Req, type Res } from './http.js';
import { loadMonthlyReport } from './monthlyReport.js';
import { throttle } from './rateLimit.js';
import { renderReportPdf, reportFileName } from './reportPdf.js';
import { requireParent } from './session.js';

/** The month of a day ("2026-10-27" is "2026-10"), by the Phnom Penh calendar. */
const currentMonth = (now: Date = new Date()): string => toISODate(phnomPenhDate(now)).slice(0, 7);

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The report of a month as a PDF, in the person's language when none is asked for. */
const makeReport = async (db: Db, month: string, lang: Lang, now: Date) => renderReportPdf(await loadMonthlyReport(db, month, now), lang);

/**
 * GET /api/report/monthly?month=2026-10&lang=km: the family's month as a PDF (money, subscriptions, health and what is coming up).
 * Parents only. Without a month it is last month; a month still going gives the numbers so far.
 */
export const getMonthlyPdf = async (db: Db, req: Req, res: Res) => {
  const user = await requireParent(req);
  const params = new URL(req.url ?? '/', 'http://localhost').searchParams;
  const now = new Date();
  const month = params.get('month') ?? previousMonth(currentMonth(now));
  if (!MONTH.test(month) || month > currentMonth(now)) throw new HttpError(400, 'Choose a month up to this one', 'bad_month');
  const asked = params.get('lang');
  const lang: Lang =
    asked === 'en' || asked === 'km'
      ? asked
      : (await db.query<{ language: string | null }>(`SELECT language FROM app_settings WHERE user_id = $1`, [user.username]))[0]?.language === 'en'
        ? 'en'
        : 'km';
  // Drawing a PDF is real work: a generous limit an hour is plenty for downloading a few months.
  await throttle(db, `report|${user.username}`, { max: 20, windowMinutes: 60, message: 'Too many reports in the last hour. Try again later.' });
  const pdf = await makeReport(db, month, lang, now);
  res.status(200);
  res.setHeader('Content-Type', 'application/pdf');
  fileHeaders(res, 'pdf');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Disposition', `attachment; filename="${reportFileName(month)}"`);
  res.send(pdf);
};

/** The words under the file in Telegram. */
export const pdfCaption = (month: string, lang: Lang): string => {
  const months = {
    en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    km: ['មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ'],
  };
  const name = months[lang][Number(month.slice(5, 7)) - 1];
  return lang === 'en' ? `📄 ${name} ${month.slice(0, 4)}: the family report` : `📄 របាយការណ៍គ្រួសារ ខែ${name} ${month.slice(0, 4)}`;
};

/**
 * Makes last month's report once and hands out the PDF for each language asked for, so the chats of a household share the work.
 * The first of the month is `month`'s next day, so the numbers are final.
 */
export const reportMaker = (db: Db, month: string, now: Date) => {
  let data: Promise<Awaited<ReturnType<typeof loadMonthlyReport>>> | null = null;
  const files = new Map<Lang, Promise<Buffer>>();
  return (lang: Lang): Promise<Buffer> => {
    data ??= loadMonthlyReport(db, month, now);
    let file = files.get(lang);
    if (!file) {
      file = data.then((report) => renderReportPdf(report, lang));
      files.set(lang, file);
    }
    return file;
  };
};
