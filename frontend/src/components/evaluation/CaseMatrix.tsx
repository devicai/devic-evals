import { Card, Space, Table, Tooltip, Typography } from 'antd';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faArrowTrendDown } from '@fortawesome/free-solid-svg-icons';
import { Link } from '../../navigation';
import type { Experiment, Run } from '../../api';
import {
  caseMatrix,
  outcomeOf,
  regressions,
  runDetails,
  runPath,
  runsPath,
  type MatrixRow,
} from '../../lib/visual';
import { BaselineTag } from './Tags';
import { OutcomeIcon, outcomeLabel, useOutcomeColors } from './Verdicts';

const { Text } = Typography;
const SHOWN = 12;

function RunChip({ run, to, regression }: { run: Run; to: string; regression: boolean }) {
  const colors = useOutcomeColors();
  const outcome = outcomeOf(run);
  const { background, border } = colors(outcome);
  const text = [outcomeLabel(outcome), runDetails(run), regression && 'the baseline passed']
    .filter(Boolean)
    .join(' · ');
  return (
    <Tooltip title={text}>
      <Link
        to={to}
        className="run-chip mark-link"
        aria-label={`${run.caseId}, ${run.model}: ${text}`}
        style={{ backgroundColor: background, borderColor: border }}
      >
        <OutcomeIcon outcome={outcome} />
        {run.toolCount === undefined
          ? `#${run.repetition}`
          : `#${run.repetition} · ${run.toolCount} ${run.toolCount === 1 ? 'tool' : 'tools'}`}
        {regression && <FontAwesomeIcon aria-hidden icon={faArrowTrendDown} />}
      </Link>
    </Tooltip>
  );
}

/** Every run by case and model. It shows whether a problem follows the case or the model. */
export function CaseMatrix({ experiment }: { experiment: Experiment }) {
  const { id, runs, models } = experiment;
  const worse = regressions(runs, models[0]);
  return (
    <Card
      size="small"
      title={
        experiment.contextVariants?.length || experiment.reasoningEfforts?.length
          ? 'Runs by case and configuration'
          : 'Runs by case and model'
      }
    >
      <Table<MatrixRow>
        size="small"
        rowKey="caseId"
        dataSource={caseMatrix(runs, models)}
        scroll={{ x: 'max-content' }}
        locale={{ emptyText: 'This experiment has no runs' }}
        pagination={{ pageSize: 10, hideOnSinglePage: true, showSizeChanger: false }}
        columns={[
          {
            title: 'Case',
            render: (_, row) => (
              <Link className="link" to={runsPath(id, { case: [row.caseId] })}>
                {row.caseId}
              </Link>
            ),
          },
          ...models.map((model, index) => ({
            key: model,
            title: (
              <Space>
                {model}
                {index === 0 && models.length > 1 && <BaselineTag />}
              </Space>
            ),
            render: (_: unknown, row: MatrixRow) => {
              const cell = row.cells[index];
              if (!cell.runs.length) return '—';
              return (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, maxWidth: 520 }}>
                  {cell.runs.slice(0, SHOWN).map((run) => (
                    <RunChip
                      key={run.id}
                      run={run}
                      to={runPath(id, run.id)}
                      regression={worse.has(run.id)}
                    />
                  ))}
                  {cell.runs.length > SHOWN && (
                    <Link
                      className="link"
                      to={runsPath(id, { case: [row.caseId], model: [model] })}
                    >
                      See all {cell.runs.length}
                    </Link>
                  )}
                  {cell.runs.length > 1 && (
                    <Text type="secondary" style={{ alignSelf: 'center' }}>
                      {cell.passed} of {cell.runs.length} passed
                    </Text>
                  )}
                </div>
              );
            },
          })),
        ]}
      />
      <div style={{ marginTop: 8 }}>
        <Text type="secondary">
          The number after # is the repetition. Select a run to open it.
          {worse.size > 0 && (
            <>
              {' '}
              <FontAwesomeIcon aria-hidden icon={faArrowTrendDown} /> marks a run that did not pass
              where the baseline did.
            </>
          )}
        </Text>
      </div>
    </Card>
  );
}
