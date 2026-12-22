import { Card, Tag, Tooltip, Typography, theme } from 'antd';
import { Link } from '../../navigation';
import type { Experiment } from '../../api';
import { countVerdicts } from '../../lib/evaluation';
import { formatPercent } from '../../lib/format';
import {
  countOutcomes,
  coverage,
  experimentResult,
  headline,
  OUTCOMES,
  runsPath,
  type Coverage,
} from '../../lib/visual';
import { Meter } from './Meter';
import { VerdictSummary } from './Tags';
import { OutcomeIcon, outcomeLabel, useOutcomeColors } from './Verdicts';

const { Text } = Typography;

const COVERAGE: Record<Coverage['key'], string> = {
  runs: 'Runs completed',
  verdicts: 'Turns with a verdict',
  results: 'Run results written',
  usage: 'Turns with reported usage',
};

/** The share of runs with each outcome. Every part opens those runs. */
function OutcomeBar({ experiment }: { experiment: Experiment }) {
  const colors = useOutcomeColors();
  const { runs, id } = experiment;
  const count = countOutcomes(runs);
  const present = [...OUTCOMES].reverse().filter((outcome) => count[outcome] > 0);
  return (
    <>
      <div className="outcome-bar" aria-hidden>
        {present.map((outcome) => (
          <Tooltip
            key={outcome}
            title={`${outcomeLabel(outcome)}: ${count[outcome]} of ${runs.length} runs`}
          >
            <Link
              tabIndex={-1}
              className="mark-link"
              to={runsPath(id, { outcome: [outcome] })}
              style={{ flex: `${count[outcome]} 1 0`, backgroundColor: colors(outcome).solid }}
            />
          </Tooltip>
        ))}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 20px', marginTop: 8 }}>
        {present.map((outcome) => (
          <Link
            key={outcome}
            className="link"
            to={runsPath(id, { outcome: [outcome] })}
            aria-label={`${outcomeLabel(outcome)}: ${count[outcome]} of ${runs.length} runs. See them`}
          >
            <OutcomeIcon outcome={outcome} size={11} /> <Text strong>{count[outcome]}</Text>{' '}
            {outcomeLabel(outcome)}
          </Link>
        ))}
      </div>
    </>
  );
}

export function ExperimentOverview({
  experiment,
  showConclusions = true,
}: {
  experiment: Experiment;
  showConclusions?: boolean;
}) {
  const { token } = theme.useToken();
  const { runs, results, balance, criteria, models } = experiment;
  const result = experimentResult(results);
  const cancelled = experiment.status === 'cancelled';
  const turns = countVerdicts(runs);
  const blocking = balance?.checks.filter((check) => check.severity !== 'warn') ?? [];
  const missed = blocking.filter((check) => !check.passed).length;

  return (
    <Card>
      <div className="result-columns" style={{ padding: 6 }}>
        <section aria-label="Outcome">
          <div
            style={{
              fontSize: 22,
              fontWeight: 600,
              lineHeight: 1.3,
              color: token.colorTextHeading,
            }}
          >
            {headline(runs)}
          </div>
          <div style={{ margin: '4px 0 14px' }}>
            <Text type="secondary">
              A run passes when all its turns pass. Completed only means that it ended.
            </Text>
          </div>
          {runs.length > 0 && <OutcomeBar experiment={experiment} />}
        </section>

        <section aria-label="Coverage" style={{ display: 'grid', gap: 10, alignContent: 'start' }}>
          {coverage(experiment).map(({ key, done, total }) => (
            <div key={key}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
                <Text type="secondary">{COVERAGE[key]}</Text>
                <Text>{total ? `${done} of ${total}` : 'No turns yet'}</Text>
              </div>
              <Meter value={total ? (100 * done) / total : 0} />
            </div>
          ))}
        </section>

        {showConclusions && (
          <section
            aria-label="Conclusions"
            style={{ display: 'grid', gap: 10, alignContent: 'start' }}
          >
            <div>
              <Text type="secondary">Acceptance criteria</Text>
              <div>
                {!criteria.length ? (
                  'None defined'
                ) : !balance ? (
                  cancelled ? (
                    'Not checked'
                  ) : (
                    'Checked when every run is completed'
                  )
                ) : balance.approved === null ? (
                  'Only warnings, nothing blocks approval'
                ) : (
                  <a className="link" href="#criteria">
                    <Tag color={balance.approved ? 'success' : 'red'}>
                      {balance.approved ? 'Criteria met' : 'Criteria not met'}
                    </Tag>
                    {balance.approved
                      ? `${blocking.length} of ${blocking.length} required`
                      : `${missed} of ${blocking.length} required missed`}
                  </a>
                )}
              </div>
            </div>
            {models.length === 1 && balance?.metrics[0] && (
              <div>
                <Text type="secondary">Pass rate by run</Text>
                <div>{formatPercent(balance.metrics[0].passRate)}</div>
              </div>
            )}
            <div>
              <Text type="secondary">Verdicts by turn</Text>
              <div>
                <VerdictSummary count={turns} />
              </div>
            </div>
            <div>
              <Text type="secondary">Supervisor conclusion</Text>
              <div>
                {result ? (
                  <a className="link" href="#experiment-result">
                    Read version {result.version}
                  </a>
                ) : (
                  `Not written${cancelled ? '' : ' yet'}`
                )}
              </div>
            </div>
          </section>
        )}
      </div>
    </Card>
  );
}
