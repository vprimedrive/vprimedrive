"use client";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatNaira } from "@vprime/core";

export interface DayPoint {
  day: string; trips: number; completed: number; cancelled: number; revenue_kobo: number;
  commission_kobo: number; driver_earnings_kobo: number; new_users: number; new_drivers: number; active_drivers: number;
}

const axis = { fontSize: 11, fill: "#6B7671" };
const fmtDay = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-NG", { day: "numeric", month: "short" });
const tooltipStyle = { borderRadius: 12, border: "1px solid #E3E8E6", fontSize: 12, boxShadow: "0 8px 24px rgba(17,22,20,.08)" };

export function RevenueChart({ data }: { data: DayPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <AreaChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
        <defs>
          <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#06CF9C" stopOpacity={0.35} />
            <stop offset="100%" stopColor="#06CF9C" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="#EEF1F0" />
        <XAxis dataKey="day" tickFormatter={fmtDay} tick={axis} axisLine={false} tickLine={false} />
        <YAxis tickFormatter={(v) => `₦${Math.round(v / 100000)}k`} tick={axis} axisLine={false} tickLine={false} width={48} />
        <Tooltip contentStyle={tooltipStyle} labelFormatter={(d) => fmtDay(String(d))} formatter={(v, n) => [formatNaira(Number(v)), n === "revenue_kobo" ? "Gross volume" : "Platform revenue"]} />
        <Area type="monotone" dataKey="revenue_kobo" stroke="#06CF9C" strokeWidth={2} fill="url(#rev)" />
        <Line type="monotone" dataKey="commission_kobo" stroke="#111614" strokeWidth={1.5} dot={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function TripsChart({ data }: { data: DayPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
        <CartesianGrid vertical={false} stroke="#EEF1F0" />
        <XAxis dataKey="day" tickFormatter={fmtDay} tick={axis} axisLine={false} tickLine={false} />
        <YAxis allowDecimals={false} tick={axis} axisLine={false} tickLine={false} width={28} />
        <Tooltip contentStyle={tooltipStyle} labelFormatter={(d) => fmtDay(String(d))} cursor={{ fill: "#EAF9F3" }} />
        <Bar dataKey="completed" name="Completed" stackId="a" fill="#06CF9C" radius={[0, 0, 0, 0]} />
        <Bar dataKey="cancelled" name="Cancelled" stackId="a" fill="#C9D2CE" radius={[6, 6, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function GrowthChart({ data }: { data: DayPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={200}>
      <LineChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
        <CartesianGrid vertical={false} stroke="#EEF1F0" />
        <XAxis dataKey="day" tickFormatter={fmtDay} tick={axis} axisLine={false} tickLine={false} />
        <YAxis allowDecimals={false} tick={axis} axisLine={false} tickLine={false} width={28} />
        <Tooltip contentStyle={tooltipStyle} labelFormatter={(d) => fmtDay(String(d))} />
        <Line type="monotone" dataKey="new_users" name="New users" stroke="#06CF9C" strokeWidth={2} dot={false} />
        <Line type="monotone" dataKey="new_drivers" name="Driver applications" stroke="#111614" strokeWidth={2} dot={false} />
        <Line type="monotone" dataKey="active_drivers" name="Active drivers" stroke="#3E7BFA" strokeWidth={2} dot={false} strokeDasharray="4 3" />
      </LineChart>
    </ResponsiveContainer>
  );
}
