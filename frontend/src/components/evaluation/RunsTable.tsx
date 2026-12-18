import { Table, Tag, Typography } from 'antd';
import { Link } from 'react-router';
import type { Experiment, Run } from '../../api';
import { countVerdicts, runUsage, versionsOf } from '../../lib/evaluation';
import { formatCost, formatDuration, formatNumber } from '../../lib/format';
import { StatusTag, VerdictSummary } from './Tags';

const { Text } = Typography;

const filtersOf = (values: string[]) =>
  [...new Set(values)].map((value) => ({ text: value, value }));

/** A total that skips unmeasured turns would look lower than it is. */
function measured(run: Run, format: (usage: ReturnType<typeof runUsage>) => string) {
  const usage = runUsage(run);
  if (!usage.measured) return '—';
  return (
    <>
      {format(usage)}
      {usage.measured < usage.turns && (
        <div>
          <Text type="secondary">
            {usage.measured} of {usage.turns} turns
          </Text>
        </div>
      )}
    </>
  );
}

export function RunsTable({ experiment }: { experiment: Experiment }) {
  const { runs, results, models } = experiment;
  return (
    <Table<Run>
      size="small"
      rowKey="id"
      dataSource={runs}
      scroll={{ x: 'max-content' }}
      pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }}
      columns={[
        {
          title: 'Case',
          sorter: (a, b) => a.caseId.localeCompare(b.caseId),
          filters: filtersOf(runs.map((run) => run.caseId)),
          onFilter: (value, run) => run.caseId === value,
          render: (_, run) => (
            <Link
              className="link"
              to={`/experiments/${encodeURIComponent(experiment.id)}/runs/${encodeURIComponent(run.id)}`}
            >
              {run.caseId}
            </Link>
          ),
        },
        {
          title: 'Model',
          dataIndex: 'model',
          filters: filtersOf(models),
          onFilter: (value, run) => run.model === value,
        },
        { title: 'Repetition', dataIndex: 'repetition' },
        ...(experiment.catalog
          ? [
              {
                title: 'Smart Tools',
                sorter: (a: Run, b: Run) => (a.toolCount ?? 0) - (b.toolCount ?? 0),
                render: (_: unknown, run: Run) => (
                  <Link
                    className="link"
                    to={`/experiments/${encodeURIComponent(experiment.id)}/runs/${encodeURIComponent(run.id)}?tab=catalog`}
                  >
                    {run.toolCount ?? 'View'} {run.toolCount === 1 ? 'tool' : 'tools'}
                  </Link>
                ),
              },
            ]
          : []),
        {
          title: 'Status',
          filters: filtersOf(runs.map((run) => run.status)),
          onFilter: (value, run) => run.status === value,
          render: (_, run) => <StatusTag status={run.status} />,
        },
        {
          title: 'Turns',
          render: (_, run) => <VerdictSummary count={countVerdicts([run])} />,
        },
        {
          title: 'Tokens',
          sorter: (a, b) => {
            const total = (run: Run) => runUsage(run).inputTokens + runUsage(run).outputTokens;
            return total(a) - total(b);
          },
          render: (_, run) =>
            measured(run, (usage) => formatNumber(usage.inputTokens + usage.outputTokens)),
        },
        {
          title: 'Cost',
          sorter: (a, b) => runUsage(a).costUsd - runUsage(b).costUsd,
          render: (_, run) => measured(run, (usage) => formatCost(usage.costUsd)),
        },
        {
          title: 'Latency',
          sorter: (a, b) => runUsage(a).latencyMs - runUsage(b).latencyMs,
          render: (_, run) => measured(run, (usage) => formatDuration(usage.latencyMs)),
        },
        {
          title: 'Result',
          render: (_, run) => {
            const [latest] = versionsOf(results, run.id);
            return latest ? <Tag>Version {latest.version}</Tag> : '—';
          },
        },
      ]}
    />
  );
}
