const NONE = '—';

export const formatDate = (value?: string) => {
  const date = value ? new Date(value) : undefined;
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' })
    : NONE;
};

export const formatNumber = (value: number | null | undefined) =>
  value == null ? NONE : value.toLocaleString('en', { maximumFractionDigits: 2 });

export const formatPercent = (value: number | null | undefined) =>
  value == null ? NONE : `${formatNumber(Math.round(value * 10) / 10)}%`;

export const formatCost = (value: number | null | undefined) =>
  value == null
    ? NONE
    : `$${value.toLocaleString('en', {
        minimumFractionDigits: 2,
        maximumFractionDigits: value < 1 ? 5 : 2,
      })}`;

export const formatDuration = (ms: number | null | undefined) =>
  ms == null
    ? NONE
    : ms < 1000
      ? `${Math.round(ms)} ms`
      : `${formatNumber(Math.round(ms / 100) / 10)} s`;

export function formatMetric(metric: string, value: number | null) {
  switch (metric) {
    case 'passRate':
    case 'resultRate':
    case 'savingsPct':
      return formatPercent(value);
    case 'costUsd':
      return formatCost(value);
    case 'latencyP95Ms':
      return formatDuration(value);
    default:
      return formatNumber(value);
  }
}

export const METRIC_LABELS: Record<string, string> = {
  passRate: 'Pass rate',
  resultRate: 'Result rate',
  savingsPct: 'Cost savings',
  compactions: 'Successful compactions',
  offloadTurns: 'Turns with offload',
  regressions: 'Regressions',
  costUsd: 'Cost',
  tokens: 'Tokens',
  latencyP95Ms: 'Latency p95',
};
