import { ArchiveAction } from './Organization';
import { Checkbox, Table, Tag, Typography } from 'antd';
import { useSearchParams } from 'react-router';
import { Link } from '../../navigation';
import type { Experiment, Run } from '../../api';
import { runUsage, versionsOf } from '../../lib/evaluation';
import { formatCost, formatDuration, formatNumber } from '../../lib/format';
import { outcomeOf, OUTCOMES, runPath, type RunFilter } from '../../lib/visual';
import { StatusTag } from './Tags';
import { outcomeLabel, OutcomeTag, VerdictStrip } from './Verdicts';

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

export function RunsTable({ experiment, reload }: { experiment: Experiment; reload: () => void }) {
  const { runs: allRuns, results, models } = experiment;
  // The address keeps the filters, so other views can link to a set of runs.
  const [params, setParams] = useSearchParams();
  const showArchived = params.get('includeArchived') === 'true';
  const runs = showArchived ? allRuns : allRuns.filter((r) => !r.archivedAt);
  const filtered = (name: RunFilter) => {
    const values = params.getAll(name);
    return { key: name, filteredValue: values.length ? values : null };
  };
  const changeFilters = (filters: Record<string, unknown[] | null>) => {
    const next = new URLSearchParams({ tab: 'runs' });
    if (showArchived) next.set('includeArchived', 'true');
    for (const name of ['outcome', 'case', 'model', 'status'] satisfies RunFilter[]) {
      for (const value of filters[name] ?? []) next.append(name, String(value));
    }
    if (next.toString() !== params.toString()) setParams(next, { replace: true });
  };
  return (
    <>
      <Checkbox
        style={{ marginBottom: 12 }}
        checked={showArchived}
        onChange={(event) => {
          const next = new URLSearchParams(params);
          if (event.target.checked) next.set('includeArchived', 'true');
          else next.delete('includeArchived');
          setParams(next, { replace: true });
        }}
      >
        Show archived
      </Checkbox>
      <Table<Run>
        size="small"
        rowKey="id"
        dataSource={runs}
        scroll={{ x: 'max-content' }}
        onChange={(_, filters) => changeFilters(filters)}
        pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }}
        columns={[
          {
            title: 'Case',
            ...filtered('case'),
            sorter: (a, b) => a.caseId.localeCompare(b.caseId),
            filters: filtersOf(runs.map((run) => run.caseId)),
            onFilter: (value, run) => run.caseId === value,
            render: (_, run) => (
              <Link className="link" to={runPath(experiment.id, run.id)}>
                {run.caseId}
              </Link>
            ),
          },
          {
            title: 'Model',
            ...filtered('model'),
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
            title: 'Outcome',
            ...filtered('outcome'),
            sorter: (a, b) => OUTCOMES.indexOf(outcomeOf(a)) - OUTCOMES.indexOf(outcomeOf(b)),
            filters: OUTCOMES.map((value) => ({ value, text: outcomeLabel(value) })),
            onFilter: (value, run) => outcomeOf(run) === value,
            render: (_, run) => <OutcomeTag outcome={outcomeOf(run)} />,
          },
          {
            title: 'Verdicts by turn',
            render: (_, run) => <VerdictStrip turns={run.turns} max={12} />,
          },
          {
            title: 'Status',
            ...filtered('status'),
            filters: filtersOf(runs.map((run) => run.status)),
            onFilter: (value, run) => run.status === value,
            render: (_, run) => <StatusTag status={run.status} />,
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
          {
            title: 'Actions',
            render: (_, run) => (
              <ArchiveAction kind="runs" item={run} experimentId={experiment.id} reload={reload} />
            ),
          },
        ]}
      />
    </>
  );
}
