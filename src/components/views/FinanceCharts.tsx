import { Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { uiLocale } from '../UI';

const TOOLTIP_STYLE = {
  borderRadius: '12px',
  border: 'none',
  boxShadow: '0 8px 20px rgba(0,0,0,0.1)',
  fontSize: '12px',
  background: 'var(--tooltip-bg)',
  color: 'var(--tooltip-text)',
};

interface ChartDataItem {
  name: string;
  value: number;
}

interface ScheduleItem {
  date: Date;
  principal: number;
  interest: number;
  balance: number;
}

interface Props {
  chartType: 'loan' | 'subscriptions';
  categoryData: ChartDataItem[];
  subCategoryData: ChartDataItem[];
  visibleSchedule: ScheduleItem[];
  colors: string[];
  isDark: boolean;
  t: (k: string) => string;
}

export default function FinanceCharts({ chartType, subCategoryData, visibleSchedule, colors, isDark, t }: Props) {
  switch (chartType) {
    case 'loan':
      return (
        <div className="h-64 w-full mt-4">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={visibleSchedule} margin={{ top: 10, right: 0, left: -20, bottom: 0 }}>
              <defs>
                <linearGradient id="colorPrincipal" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10B981" stopOpacity={0.1} />
                  <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="colorInterest" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#EF4444" stopOpacity={0.1} />
                  <stop offset="95%" stopColor="#EF4444" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={isDark ? '#334155' : '#f1f5f9'} />
              <XAxis
                dataKey="date"
                tickFormatter={(d) => new Date(d).toLocaleDateString(uiLocale(), { month: 'short' })}
                stroke="#94a3b8"
                fontSize={12}
                tickLine={false}
                axisLine={false}
              />
              <YAxis stroke="#94a3b8" fontSize={12} tickLine={false} axisLine={false} />
              <Tooltip
                content={({ active, payload }) => {
                  if (active && payload?.length) {
                    const principal = Number(payload[0].value);
                    const interest = Number(payload[1].value);
                    const total = principal + interest;
                    const dateLabel = new Date(payload[0].payload.date).toLocaleDateString(uiLocale(), { month: 'short', year: 'numeric' });
                    return (
                      <div className="bg-white dark:bg-slate-900 p-4 rounded-xl shadow-sm border border-slate-100 dark:border-slate-800">
                        <p className="font-bold text-slate-500 mb-3 text-xs ">{dateLabel}</p>
                        <div className="space-y-2 text-sm">
                          <div className="flex justify-between gap-4">
                            <span className="text-emerald-500 dark:text-emerald-400 font-bold">{t('principal')}:</span>
                            <span className="font-mono text-slate-700 dark:text-slate-200">${principal.toFixed(2)}</span>
                          </div>
                          <div className="flex justify-between gap-4">
                            <span className="text-rose-500 dark:text-rose-400 font-bold">{t('interest')}:</span>
                            <span className="font-mono text-slate-700 dark:text-slate-200">${interest.toFixed(2)}</span>
                          </div>
                          <div className="pt-2 mt-2 border-t border-slate-100 dark:border-slate-700 flex justify-between gap-4">
                            <span className="text-slate-900 dark:text-white font-bold">{t('totalPayment') || 'Total Payment'}:</span>
                            <span className="font-mono font-bold text-slate-900 dark:text-white">${total.toFixed(2)}</span>
                          </div>
                        </div>
                      </div>
                    );
                  }
                  return null;
                }}
              />
              <Area type="monotone" dataKey="principal" stackId="1" stroke="#10B981" fill="url(#colorPrincipal)" />
              <Area type="monotone" dataKey="interest" stackId="1" stroke="#EF4444" fill="url(#colorInterest)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      );

    case 'subscriptions':
      return (
        <div className="h-56 w-full">
          {subCategoryData.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={subCategoryData} cx="50%" cy="50%" innerRadius={40} outerRadius={65} paddingAngle={8} dataKey="value">
                  {subCategoryData.map((entry, index) => (
                    <Cell key={`sub-cell-${entry.name}`} fill={colors[index % colors.length]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={TOOLTIP_STYLE} />
              </PieChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full flex items-center justify-center text-slate-500 dark:text-slate-400 text-xs italic">No active subscriptions</div>
          )}
        </div>
      );
  }
}
