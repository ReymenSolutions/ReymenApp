"use client";

import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export function WorkshopIncomeChart({
  points,
  es,
}: {
  points: { label: string; amount: number }[];
  es: boolean;
}) {
  const money = new Intl.NumberFormat(es ? "es-MX" : "en-US", {
    style: "currency",
    currency: "MXN",
  });
  return (
    <div className="h-52 min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart
          data={points}
          accessibilityLayer
          margin={{ left: 0, right: 16, top: 10, bottom: 0 }}
        >
          <CartesianGrid stroke="#435568" strokeDasharray="3 3" />
          <XAxis
            dataKey="label"
            tick={{ fill: "#b7c9db", fontSize: 11 }}
            minTickGap={24}
          />
          <YAxis
            tick={{ fill: "#b7c9db", fontSize: 11 }}
            tickFormatter={(v) => "$" + Number(v).toLocaleString()}
            width={62}
          />
          <Tooltip
            contentStyle={{ background: "#132234", borderColor: "#384a60" }}
            formatter={(v) => money.format(Number(v))}
          />
          <Line
            name={es ? "Ingresos" : "Income"}
            type="linear"
            dataKey="amount"
            stroke="#38bdf8"
            strokeWidth={2.5}
            dot={{ r: 2 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
