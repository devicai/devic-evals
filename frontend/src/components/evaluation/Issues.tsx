import { Card, Space, Typography, theme } from 'antd';
import { Link } from '../../navigation';
import type { Experiment } from '../../api';
import { countVerdicts } from '../../lib/evaluation';
import { findIssues, runDetails, runPath, runsPath } from '../../lib/visual';
import { OutcomeTag, VerdictStrip } from './Verdicts';

const { Text } = Typography;
const SHOWN = 5;

/** Runs that did not pass, with the observation that explains it. */
export function Issues({ experiment }: { experiment: Experiment }) {
  const { token } = theme.useToken();
  const { id, runs, models } = experiment;
  const issues = findIssues(runs);
  const { pass } = countVerdicts(runs);
  return (
    <Card size="small"
      title="What needs attention"
      extra={
        issues.length > 0 && (
          <Link className="link" to={runsPath(id, { outcome: ['fail', 'review'] })}>
            {issues.length > SHOWN ? `See all ${issues.length} runs` : 'See in the table'}
          </Link>
        )
      }
    >
      {!issues.length && (
        <Text type="secondary">
          {pass
            ? 'No turn was marked as review or fail.'
            : 'The supervisor has not assessed any turn.'}
        </Text>
      )}
      {issues.slice(0, SHOWN).map(({ run, outcome, turn, others }) => (
        <div
          key={run.id}
          className="issue-row"
          style={{ borderColor: token.colorBorderSecondary }}
        >
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              gap: '6px 16px',
            }}
          >
            <Space size={8} wrap>
              <OutcomeTag outcome={outcome} />
              <Link className="link" to={runPath(id, run.id)}>
                {run.caseId}
              </Link>
              <Text type="secondary">
                {models.length > 1 && `${run.model} · `}
                {runDetails(run)}
              </Text>
            </Space>
            <VerdictStrip turns={run.turns} />
          </div>
          <div className="clamp">{turn.decision.observation}</div>
          <div>
            <Link className="link" to={runPath(id, run.id, { turn: turn.seq })}>
              Open turn {turn.seq} →
            </Link>
            {others > 0 && (
              <Text type="secondary">
                {' '}
                and {others} more {others === 1 ? 'turn' : 'turns'} to look at
              </Text>
            )}
          </div>
        </div>
      ))}
    </Card>
  );
}
