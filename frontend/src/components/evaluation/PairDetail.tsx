import { Link } from '../../navigation';
import { Space, Tooltip, Typography, theme } from 'antd';
import type { ComparedRun, Pair } from '../../lib/comparison';
import { formatCost, formatDuration, formatNumber } from '../../lib/format';
import { findIssues, runPath } from '../../lib/visual';
import { OutcomeIcon, outcomeLabel } from './Verdicts';

const { Text } = Typography;

export function RunLink({ id, item }: { id: string; item: ComparedRun }) {
  const { run, outcome } = item;
  return (
    <Link
      className="link"
      to={runPath(id, run.id)}
      aria-label={`Open ${run.caseId}, ${run.model}, repetition ${run.repetition}, ${outcomeLabel(outcome)}`}
    >
      <OutcomeIcon outcome={outcome} /> {outcomeLabel(outcome)}
    </Link>
  );
}

// One bar per turn, using the same scale for both runs. These are accumulated
// input tokens, not the size of the active context window.
function Trace({
  id,
  item,
  max,
  turns,
  color,
}: {
  id: string;
  item: ComparedRun;
  max: number;
  turns: number;
  color: string;
}) {
  const { run, total, first, cumulative } = item;
  const [issue] = findIssues([run]);
  return (
    <section className="pair-trace">
      <Space wrap>
        <Text strong>{run.model}</Text>
        <RunLink id={id} item={item} />
      </Space>
      {total ? (
        <>
          <Text type="secondary">
            {formatNumber(total.inputTokens)} input · {formatNumber(total.cachedTokens)} cached ·{' '}
            {formatNumber(total.outputTokens)} output
          </Text>
          <div className="pair-bars">
            {cumulative.map((input, i) => {
              const turn = run.turns[i];
              const label = `Turn ${turn.seq} · ${formatNumber(input)} cumulative input tokens · ${formatCost(turn.usage.costUsd)} this turn`;
              return (
                <Tooltip title={label} key={turn.id}>
                  <Link
                    aria-label={label}
                    to={runPath(id, run.id, { turn: turn.seq })}
                    style={{ width: 100 / turns + '%' }}
                  >
                    <span
                      style={{ height: (max ? (100 * input) / max : 0) + '%', background: color }}
                    />
                  </Link>
                </Tooltip>
              );
            })}
          </div>
          <div>
            <Text strong>{formatCost(total.costUsd)}</Text> · {formatCost(first)} on turn 1 ·{' '}
            {formatDuration(total.latencyMs)} total
          </div>
        </>
      ) : (
        <Text type="secondary">Usage missing for one or more turns</Text>
      )}
      {issue && (
        <div>
          <Link to={runPath(id, run.id, { turn: issue.turn.seq })} className="link">
            Turn {issue.turn.seq} →
          </Link>
          <div className="clamp">{issue.turn.decision.observation}</div>
        </div>
      )}
    </section>
  );
}

export function PairDetail({ id, pair }: { id: string; pair: Pair }) {
  const { token } = theme.useToken();
  const items = [pair.baseline, pair.candidate];
  const max = Math.max(...items.map((r) => r.total?.inputTokens ?? 0));
  const turns = Math.max(...items.map((r) => r.run.turns.length));
  return (
    <div style={{ whiteSpace: 'normal' }}>
      {items.some((r) => r.total) && (
        <Text type="secondary">Cumulative input tokens · Select a bar to open that turn</Text>
      )}
      <div className="pair-traces">
        {items.map((item, i) => (
          <Trace
            key={item.run.id}
            {...{ id, item, max, turns }}
            color={i ? token.purple : token.blue}
          />
        ))}
      </div>
    </div>
  );
}
