import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

/** Monthly spending as rounded bars in alternating periwinkle and coral, like the reference's expenses chart. */
const COLORS = ['#9894D6', '#E3949D'];

interface Props {
  data: { label: string; total: number; current: boolean }[];
  isDark: boolean;
}

const money = (n: number) => (n >= 1000 ? `$${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : `$${Math.round(n)}`);

export default function MonthlyBars({ data, isDark }: Props) {
  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, left: -12, bottom: 0 }} barCategoryGap="22%">
          <CartesianGrid vertical={false} stroke={isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.06)'} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={12} stroke={isDark ? '#94a3b8' : '#64748b'} />
          <YAxis tickFormatter={money} tickLine={false} axisLine={false} fontSize={11} width={48} stroke={isDark ? '#94a3b8' : '#64748b'} />
          <Tooltip
            cursor={{ fill: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.04)', radius: 12 }}
            formatter={(v) => [`$${Number(v).toFixed(2)}`, '']}
            separator=""
            contentStyle={{
              borderRadius: 12,
              border: 'none',
              boxShadow: '0 8px 20px rgba(0,0,0,0.12)',
              fontSize: 12,
              background: 'var(--tooltip-bg)',
              color: 'var(--tooltip-text)',
            }}
          />
          <Bar dataKey="total" radius={[14, 14, 14, 14]} maxBarSize={44}>
            {data.map((d, i) => (
              <Cell key={d.label} fill={COLORS[i % 2]} fillOpacity={d.current ? 1 : 0.85} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
