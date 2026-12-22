import { useSearchParams } from 'react-router';
import { Comparison } from './Comparison';
import { pairRuns } from '../../lib/comparison';
import { ContextComparison } from './ContextComparison';
import type { ReactNode } from 'react';
import { Alert, Card, Space, Table, Tag, Typography, theme } from 'antd';
import type { Criterion, Experiment } from '../../api';
import { countVerdicts, EXPERIMENT_SCOPE, savings } from '../../lib/evaluation';
import {
  formatCost,
  formatDuration,
  formatMetric,
  formatNumber,
  formatPercent,
  METRIC_LABELS,
} from '../../lib/format';
import { checkScale, experimentResult } from '../../lib/visual';
import { CaseMatrix } from './CaseMatrix';
import { GoalsCard } from './Goals';
import { ExperimentOverview } from './ExperimentOverview';
import { Issues } from './Issues';
import { Meter } from './Meter';
import { ResultFields } from './ResultFields';
import { ResultVersions } from './ResultVersions';
import { RunUsageChart } from './RunUsageChart';
import { BaselineTag, VerdictSummary } from './Tags';
import { UsageSummary } from './UsageSummary';

const { Text } = Typography;

/** A value with a bar that compares it with the other models. */
function Compared({
  value,
  part,
  values,
  children,
}: {
  value?: number | null;
  part?: number | null;
  values: (number | null | undefined)[];
  children: ReactNode;
}) {
  const known = values.filter((item) => item != null);
  const top = Math.max(0, ...known);
  return (
    <div style={{ minWidth: 110 }}>
      {children}
      {value != null && known.length > 1 && top > 0 && (
        <Meter value={(100 * value) / top} part={(100 * (part ?? 0)) / top} />
      )}
    </div>
  );
}

function Metrics({ experiment }: { experiment: Experiment }) {
  const { models, runs, balance } = experiment;
  const official = (model: string) => balance?.metrics.find((item) => item.model === model);
  const baselineCost = official(models[0])?.costUsd ?? null;
  const all = balance?.metrics ?? [];
  const reported = runs.some((run) => run.turns.some((turn) => turn.usage));
  // With one model and no usage, the overview already says everything this table has.
  if (models.length < 2 && !reported) return null;

  return (
    <Card
      size="small"
      title={
        experiment.contextVariants?.length
          ? 'Metrics by configuration'
          : experiment.reasoningEfforts?.length
            ? 'Metrics by model and reasoning effort'
            : 'Metrics by model'
      }
    >
      <Table
        size="small"
        rowKey="model"
        pagination={false}
        scroll={{ x: 'max-content' }}
        dataSource={models.map((model, index) => ({
          model,
          index,
          runs: runs.filter((run) => run.model === model),
          metrics: official(model),
        }))}
        columns={[
          {
            title:
              experiment.contextVariants?.length || experiment.reasoningEfforts?.length
                ? 'Configuration'
                : 'Model',
            render: (_, row) => {
              const resolved = new Set(
                row.runs.flatMap(({ host }) => {
                  if (!host?.setupId) return [];
                  const setup = experiment.agentSetups?.[host.setupId];
                  return setup
                    ? [host.model + ' · ' + (setup.reasoningEffort ?? 'Provider default')]
                    : [];
                }),
              );
              return (
                <>
                  <Space>
                    <Text strong>{row.model}</Text>
                    {row.index === 0 && <BaselineTag />}
                  </Space>
                  {resolved.size > 1 ? (
                    <div>
                      <Text type="warning">Multiple execution settings</Text>
                    </div>
                  ) : resolved.size === 1 && !resolved.has(row.model) ? (
                    <div>
                      <Text type="secondary">Executed as {Array.from(resolved)[0]}</Text>
                    </div>
                  ) : null}
                </>
              );
            },
          },
          {
            title: 'Runs completed',
            render: (_, row) =>
              `${row.runs.filter((run) => run.status === 'completed').length} of ${row.runs.length}`,
          },
          {
            title: 'Pass rate',
            render: (_, row) => (
              <div style={{ minWidth: 110 }}>
                {formatPercent(row.metrics?.passRate)}
                {row.metrics && <Meter value={row.metrics.passRate} />}
              </div>
            ),
          },
          {
            title: 'Cost',
            render: (_, row) => {
              const saved =
                row.index === 0 ? null : savings(baselineCost, row.metrics?.costUsd ?? null);
              return (
                <Compared value={row.metrics?.costUsd} values={all.map((item) => item.costUsd)}>
                  {formatCost(row.metrics?.costUsd)}
                  {saved !== null && saved !== 0 && (
                    <div>
                      <Text type={saved > 0 ? 'success' : 'danger'}>
                        {formatPercent(Math.abs(saved))} {saved > 0 ? 'less' : 'more'} than baseline
                      </Text>
                    </div>
                  )}
                </Compared>
              );
            },
          },
          {
            title: 'Tokens',
            render: (_, row) => (
              <Compared
                value={row.metrics?.tokens}
                part={row.metrics?.cachedTokens}
                values={all.map((item) => item.tokens)}
              >
                {formatNumber(row.metrics?.tokens)}
                {row.metrics?.cachedTokens != null && (
                  <div>
                    <Text type="secondary">{formatNumber(row.metrics.cachedTokens)} cached</Text>
                  </div>
                )}
              </Compared>
            ),
          },
          {
            title: 'Latency p95',
            render: (_, row) => (
              <Compared
                value={row.metrics?.latencyP95Ms}
                values={all.map((item) => item.latencyP95Ms)}
              >
                {formatDuration(row.metrics?.latencyP95Ms)}
              </Compared>
            ),
          },
          {
            title: 'Turns',
            render: (_, row) => <VerdictSummary count={countVerdicts(row.runs)} />,
          },
        ]}
      />
      <div style={{ marginTop: 8 }}>
        <Text type="secondary">
          {balance
            ? 'A run passes when all its turns pass. A dash means that some turns did not report usage.'
            : 'Pass rate, cost, tokens and latency appear when every run is completed.'}
        </Text>
      </div>
    </Card>
  );
}

/** The measured value as a bar, with a line at the required value. */
function Bullet({
  rule,
  actual,
  passed,
}: {
  rule: Criterion;
  actual: number | null | undefined;
  passed?: boolean;
}) {
  const { token } = theme.useToken();
  const scale = checkScale(rule, actual);
  if (!scale) return null;
  const color = passed
    ? token.colorSuccess
    : rule.severity === 'warn'
      ? token.colorWarning
      : token.colorError;
  return (
    <div
      aria-hidden
      style={{
        position: 'relative',
        height: 6,
        margin: '6px 0 4px',
        borderRadius: 3,
        backgroundColor: token.colorFillSecondary,
      }}
    >
      <div
        style={{
          position: 'absolute',
          left: `${scale.from}%`,
          width: `${scale.to - scale.from}%`,
          height: 6,
          borderRadius: 3,
          backgroundColor: color,
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: `clamp(0px, calc(${scale.threshold}% - 1px), calc(100% - 2px))`,
          top: -4,
          width: 2,
          height: 14,
          backgroundColor: token.colorText,
        }}
      />
    </div>
  );
}

function Criteria({ experiment }: { experiment: Experiment }) {
  const { balance, criteria, models } = experiment;
  const rows = balance
    ? balance.checks
    : criteria.map((rule) => ({
        ...rule,
        model: rule.model ?? models[models.length - 1],
        actual: undefined,
        passed: undefined,
      }));
  const approved = balance?.approved;
  if (!rows.length) return null;

  return (
    <Card
      size="small"
      id="criteria"
      title="Acceptance criteria"
      extra={
        approved != null && (
          <Tag color={approved ? 'success' : 'red'}>
            {approved ? 'Criteria met' : 'Criteria not met'}
          </Tag>
        )
      }
    >
      <Table
        size="small"
        rowKey="key"
        pagination={false}
        scroll={{ x: 'max-content' }}
        dataSource={rows.map((row, key) => ({ ...row, key }))}
        columns={[
          {
            title: 'Criterion',
            render: (_, row) => (
              <Space>
                {row.name}
                {row.severity === 'warn' && <Tag>Warning only</Tag>}
              </Space>
            ),
          },
          {
            title: 'Applies to',
            render: (_, row) => (
              <>
                {row.model}
                <div>
                  <Text type="secondary">{row.caseId ?? 'All cases'}</Text>
                </div>
              </>
            ),
          },
          {
            title: 'Required',
            render: (_, row) => (
              <>
                {METRIC_LABELS[row.metric] ?? row.metric} {row.op}{' '}
                {formatMetric(row.metric, row.value)}
                {row.path && (
                  <div>
                    <Text type="secondary">{row.path}</Text>
                  </div>
                )}
              </>
            ),
          },
          {
            title: 'Actual',
            render: (_, row) => (
              <div style={{ minWidth: 160 }}>
                {row.actual === undefined
                  ? '—'
                  : row.actual === null
                    ? 'Not measured'
                    : formatMetric(row.metric, row.actual)}
                <Bullet rule={row} actual={row.actual} passed={row.passed} />
              </div>
            ),
          },
          {
            title: 'Outcome',
            render: (_, row) =>
              row.passed === undefined ? (
                <Tag>Pending</Tag>
              ) : row.passed ? (
                <Tag color="success">Met</Tag>
              ) : (
                <Tag color={row.severity === 'warn' ? 'orange' : 'red'}>Not met</Tag>
              ),
          },
        ]}
      />
      {balance && (
        <div style={{ marginTop: 8 }}>
          <Text type="secondary">The line on each bar is the required value.</Text>
        </div>
      )}
    </Card>
  );
}

export function Summary({ experiment }: { experiment: Experiment }) {
  const [params] = useSearchParams();
  const report = (
    <Card size="small" id="experiment-result" title="Supervisor conclusion">
      {experimentResult(experiment.results) ? (
        <ResultVersions results={experiment.results} scope={EXPERIMENT_SCOPE} empty="" />
      ) : (
        <Text type="secondary">
          {experiment.status === 'cancelled'
            ? 'The experiment was cancelled without a result'
            : 'The supervisor writes this result when every run is completed'}
        </Text>
      )}
    </Card>
  );
  const review = experiment.status === 'review_required' && (
    <Alert
      type="warning"
      showIcon
      message="The experiment result is waiting for review"
      description="After a run result is corrected, a supervisor has to revise the experiment result before it counts as completed."
    />
  );
  const { models, balance, runs } = experiment;
  const candidate = models.slice(1).find((m) => m === params.get('candidate')) ?? models.at(-1);
  const base = balance?.metrics.find((m) => m.model === models[0]);
  const next = balance?.metrics.find((m) => m.model === candidate);
  const pairs =
    base && next && experiment.status !== 'cancelled' ? pairRuns(runs, models[0], candidate) : [];
  if (pairs.length && pairs.length === base.runs && pairs.length === next.runs) {
    return (
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 12 }}>
        {review}
        <Comparison
          experiment={experiment}
          pairs={pairs}
          metrics={[base, next]}
          criteria={<Criteria experiment={experiment} />}
          report={report}
        />
        <GoalsCard goals={experiment.goals} report={experiment.goalReport} />
        <ContextComparison experiment={experiment} />
        <details className="comparison-more">
          <summary>All configurations, usage and billing</summary>
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <ExperimentOverview experiment={experiment} showConclusions={false} />
            <Metrics experiment={experiment} />
            {experiment.billing && (
              <Card size="small" title="Cost of the evaluation">
                <UsageSummary billing={experiment.billing} />
              </Card>
            )}
            <RunUsageChart experiment={experiment} />
          </Space>
        </details>
        <details className="comparison-more">
          <summary>Supervisor observations and run results</summary>
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <Issues experiment={experiment} />
            <ResultFields experiment={experiment} />
            {models.length > 2 && <CaseMatrix experiment={experiment} />}
          </Space>
        </details>
      </div>
    );
  }
  return (
    <Space direction="vertical" size={12} style={{ width: '100%' }}>
      {review}
      <ExperimentOverview experiment={experiment} />
      <GoalsCard goals={experiment.goals} report={experiment.goalReport} />
      <Issues experiment={experiment} />
      <Metrics experiment={experiment} />
      <ContextComparison experiment={experiment} />
      {report}
      <CaseMatrix experiment={experiment} />
      <ResultFields experiment={experiment} />
      <Criteria experiment={experiment} />
      {experiment.billing && (
        <Card size="small" title="Cost of the evaluation">
          <UsageSummary billing={experiment.billing} />
        </Card>
      )}
      <RunUsageChart experiment={experiment} />
    </Space>
  );
}
