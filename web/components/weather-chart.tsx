"use client";

import * as React from "react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { CHART_SERIES_COLORS } from "@/lib/risk";
import { formatDateTimeIST } from "@/lib/format";
import { EmptyState } from "@/components/shared/state-views";

export interface HourlyWeatherPoint {
  forecast_for: string;
  temp_c: number | null;
  rain_mm: number | null;
  is_forecast: boolean;
}

interface WeatherChartProps {
  data: HourlyWeatherPoint[];
}

export function WeatherChart({ data }: WeatherChartProps) {
  const chartData = React.useMemo(
    () =>
      data.map((pt) => ({
        timeLabel: formatDateTimeIST(pt.forecast_for),
        temp_c: pt.temp_c,
        rain_mm: pt.rain_mm,
        is_forecast: pt.is_forecast,
      })),
    [data]
  );

  // First forecast point marks boundary between past 3 days and next 3 days
  const boundaryLabel = React.useMemo(() => {
    const firstForecast = chartData.find((d) => d.is_forecast);
    return firstForecast ? firstForecast.timeLabel : undefined;
  }, [chartData]);

  if (chartData.length === 0) {
    return (
      <EmptyState message="No hourly weather snapshots available yet for this taluka." />
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Hourly Rainfall (mm/h)</CardTitle>
          <CardDescription>
            Past 3 days observed and next 3 days Open-Meteo forecast (IST)
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 8, right: 12, left: -16, bottom: 4 }}>
                <CartesianGrid stroke="#71717a" strokeOpacity={0.2} vertical={false} />
                <XAxis
                  dataKey="timeLabel"
                  tick={{ fontSize: 12, fill: "#52525b" }}
                  axisLine={{ stroke: "#e4e4e7" }}
                  tickLine={false}
                  interval="preserveStartEnd"
                  minTickGap={48}
                />
                <YAxis
                  tick={{ fontSize: 12, fill: "#52525b" }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#ffffff",
                    borderColor: "#e4e4e7",
                    fontSize: "12px",
                    borderRadius: "8px",
                    boxShadow: "none",
                  }}
                />
                {boundaryLabel && (
                  <ReferenceLine
                    x={boundaryLabel}
                    stroke="#a1a1aa"
                    strokeDasharray="3 3"
                    label={{ value: "Now", position: "top", fill: "#52525b", fontSize: 12 }}
                  />
                )}
                <Line
                  type="monotone"
                  dataKey="rain_mm"
                  name="Rainfall (mm/h)"
                  stroke={CHART_SERIES_COLORS.rainfall}
                  strokeWidth={1.75}
                  dot={false}
                  connectNulls
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Hourly Temperature (°C)</CardTitle>
          <CardDescription>
            Past 3 days observed and next 3 days Open-Meteo forecast (IST)
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 8, right: 12, left: -16, bottom: 4 }}>
                <CartesianGrid stroke="#71717a" strokeOpacity={0.2} vertical={false} />
                <XAxis
                  dataKey="timeLabel"
                  tick={{ fontSize: 12, fill: "#52525b" }}
                  axisLine={{ stroke: "#e4e4e7" }}
                  tickLine={false}
                  interval="preserveStartEnd"
                  minTickGap={48}
                />
                <YAxis
                  tick={{ fontSize: 12, fill: "#52525b" }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#ffffff",
                    borderColor: "#e4e4e7",
                    fontSize: "12px",
                    borderRadius: "8px",
                    boxShadow: "none",
                  }}
                />
                {boundaryLabel && (
                  <ReferenceLine
                    x={boundaryLabel}
                    stroke="#a1a1aa"
                    strokeDasharray="3 3"
                    label={{ value: "Now", position: "top", fill: "#52525b", fontSize: 12 }}
                  />
                )}
                <Line
                  type="monotone"
                  dataKey="temp_c"
                  name="Temperature (°C)"
                  stroke={CHART_SERIES_COLORS.temperature}
                  strokeWidth={1.75}
                  dot={false}
                  connectNulls
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
