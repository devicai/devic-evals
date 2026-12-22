import { useState } from 'react';
import { Card, Segmented, Tooltip, Typography } from 'antd';
import { Link } from '../../navigation';
import type { Experiment } from '../../api';
import { formatCost, formatDuration, formatNumber } from '../../lib/format';
import { measureRuns, runDetails, runPath, runsPath, type UsageMetric } from '../../lib/visual';
import { Meter } from './Meter';

const { Text } = Typography;
const SHOWN = 10;

const FORMAT: Record<UsageMetric, (value: number) => string> = {
  costUsd: formatCost,
  tokens: formatNumber,
  latencyMs: formatDuration,
};

/** The runs of the evaluated assistant that cost, read or took the most. */
export function RunUsageChart({ experiment }: { experiment: Experiment }) {
  const [metric, setMetric] = useState<UsageMetric>('costUsd');
  const { id, runs, models } = experiment;
  const rows = measureRuns(runs, metric);
  if (!rows.length) return null;
  const shown = rows.slice(0, SHOWN);
  const top = rows[0].value;
  const format = FORMAT[metric];
  const silent = runs.length - rows.length;
  return (
    <Card size="small"
      title="Highest usage by run"
      extra={
        <Segmented<UsageMetric>
          size="small"
          aria-label="Measure"
          value={metric}
          onChange={setMetric}
          options={[
            { value: 'costUsd', label: 'Cost' },
            { value: 'tokens', label: 'Tokens' },
            { value: 'latencyMs', label: 'Latency' },
          ]}
        />
      }
    >
      {shown.map(({ run, value, cached, partial }) => (
        <div key={run.id} className="usage-row">
          <div style={{ minWidth: 0 }}>
            <Link className="link" to={runPath(id, run.id)}>
              {run.caseId}
            </Link>
            <div>
              <Text type="secondary">
                {models.length > 1 && `${run.model} · `}
                {runDetails(run)}
              </Text>
            </div>
          </div>
          <Tooltip
            title={
              metric === 'tokens' ? `${format(value)} tokens, ${format(cached)} cached` : undefined
            }
          >
            <div>
              <Meter
                value={top ? (100 * value) / top : 0}
                part={top ? (100 * cached) / top : 0}
              />
            </div>
          </Tooltip>
          <div style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
            {format(value)}
            {metric === 'tokens' && (
              <div>
                <Text type="secondary">{format(cached)} cached</Text>
              </div>
            )}
            {partial && (
              <div>
                <Text type="secondary">Partial</Text>
              </div>
            )}
          </div>
        </div>
      ))}
      <div style={{ marginTop: 8 }}>
        <Text type="secondary">
          Evaluated assistant only, without the supervisor.
          {metric === 'tokens' && ' The lighter part of each bar was read from the cache.'}
          {rows.some((row) => row.partial) &&
            ' Partial means that some turns did not report usage.'}
          {silent > 0 && ` ${silent} of ${runs.length} runs reported nothing.`}
        </Text>{' '}
        {rows.length > SHOWN && (
          <Link className="link" to={runsPath(id)}>
            See all runs
          </Link>
        )}
      </div>
    </Card>
  );
}
