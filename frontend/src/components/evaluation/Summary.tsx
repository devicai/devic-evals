import { Alert, Card, Space, Table, Tag, Typography } from 'antd';
import type { Experiment } from '../../api';
import {
  countVerdicts,
  EXPERIMENT_SCOPE,
  savings,
} from '../../lib/evaluation';
import {
  formatCost,
  formatDuration,
  formatMetric,
  formatNumber,
  formatPercent,
  METRIC_LABELS,
} from '../../lib/format';
import { ResultVersions } from './ResultVersions';
import { BaselineTag, VerdictSummary } from './Tags';

const { Text } = Typography;

function Metrics({ experiment }: { experiment: Experiment }) {
  const { models, runs, balance } = experiment;
  const official = (model: string) =>
    balance?.metrics.find((item) => item.model === model);
  const baselineCost = official(models[0])?.costUsd ?? null;

  return (
    <Card title="Metrics by model">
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
            title: 'Model',
            render: (_, row) => (
              <Space>
                <Text strong>{row.model}</Text>
                {row.index === 0 && <BaselineTag />}
              </Space>
            ),
          },
          {
            title: 'Runs completed',
            render: (_, row) =>
              `${row.runs.filter((run) => run.status === 'completed').length} of ${row.runs.length}`,
          },
          {
            title: 'Pass rate',
            render: (_, row) => formatPercent(row.metrics?.passRate),
          },
          {
            title: 'Cost',
            render: (_, row) => {
              const saved =
                row.index === 0
                  ? null
                  : savings(baselineCost, row.metrics?.costUsd ?? null);
              return (
                <>
                  {formatCost(row.metrics?.costUsd)}
                  {saved !== null && saved !== 0 && (
                    <div>
                      <Text type={saved > 0 ? 'success' : 'danger'}>
                        {formatPercent(Math.abs(saved))}{' '}
                        {saved > 0 ? 'less' : 'more'} than baseline
                      </Text>
                    </div>
                  )}
                </>
              );
            },
          },
          {
            title: 'Tokens',
            render: (_, row) => (
              <>
                {formatNumber(row.metrics?.tokens)}
                {row.metrics?.cachedTokens != null && (
                  <div>
                    <Text type="secondary">
                      {formatNumber(row.metrics.cachedTokens)} cached
                    </Text>
                  </div>
                )}
              </>
            ),
          },
          {
            title: 'Latency p95',
            render: (_, row) => formatDuration(row.metrics?.latencyP95Ms),
          },
          {
            title: 'Turns',
            render: (_, row) => (
              <VerdictSummary count={countVerdicts(row.runs)} />
            ),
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

  return (
    <Card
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
        locale={{ emptyText: 'This experiment has no acceptance criteria' }}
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
            render: (_, row) =>
              row.actual === undefined
                ? '—'
                : row.actual === null
                  ? 'Not measured'
                  : formatMetric(row.metric, row.actual),
          },
          {
            title: 'Outcome',
            render: (_, row) =>
              row.passed === undefined ? (
                <Tag>Pending</Tag>
              ) : row.passed ? (
                <Tag color="success">Met</Tag>
              ) : (
                <Tag color={row.severity === 'warn' ? 'orange' : 'red'}>
                  Not met
                </Tag>
              ),
          },
        ]}
      />
    </Card>
  );
}

export function Summary({ experiment }: { experiment: Experiment }) {
  return (
    <Space direction="vertical" size={12} style={{ width: '100%' }}>
      {experiment.status === 'review_required' && (
        <Alert
          type="warning"
          showIcon
          message="The experiment result is waiting for review"
          description="After a run result is corrected, a supervisor has to revise the experiment result before it counts as completed."
        />
      )}
      <Metrics experiment={experiment} />
      <Criteria experiment={experiment} />
      <Card title="Experiment result">
        <ResultVersions
          results={experiment.results}
          scope={EXPERIMENT_SCOPE}
          empty={
            experiment.status === 'cancelled'
              ? 'The experiment was cancelled without a result'
              : 'The supervisor writes this result when every run is completed'
          }
        />
      </Card>
    </Space>
  );
}
