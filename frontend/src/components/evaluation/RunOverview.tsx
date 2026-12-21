import { Button, Card, Space, Tooltip, Typography, theme } from 'antd';
import type { Billing, Run } from '../../api';
import { countVerdicts } from '../../lib/evaluation';
import { formatCost, formatDuration, formatNumber } from '../../lib/format';
import { CompactionMark } from './ContextComparison';
import { outcomeOf, toolLanes, verdictOf } from '../../lib/visual';
import { VerdictSummary, VerdictTag } from './Tags';
import { hasBilling, UsageSummary } from './UsageSummary';
import { OutcomeIcon, OutcomeTag, useOutcomeColors, verdictLabel } from './Verdicts';

const { Text } = Typography;
const LANES = 8;
const ISSUES = 3;

/** Opens a turn of the conversation, or one of its calls. */
export type OpenTurn = (turn: number, call?: string) => void;

const USAGE = [
  { key: 'latencyMs', label: 'Latency', format: formatDuration },
  { key: 'costUsd', label: 'Cost', format: formatCost },
  { key: 'tokens', label: 'Tokens', format: formatNumber },
] as const;

/** Returns the reader from a turn of the conversation to its place in the map. */
export function focusTurnMap(turn?: number) {
  const block = document.querySelector<HTMLElement>(`.turn-block[data-turn="${turn}"]`);
  block?.focus({ preventScroll: true });
  block?.scrollIntoView({ block: 'center', inline: 'center' });
}

/** Turns from left to right, with the verdict, the calls and the usage of each one. */
function TurnMap({ run, selected, onOpen }: { run: Run; selected?: number; onOpen: OpenTurn }) {
  const { token } = theme.useToken();
  const colors = useOutcomeColors();
  const lanes = toolLanes(run.turns);
  const shown = lanes.slice(0, LANES);
  const rest = lanes.slice(LANES);
  const sticky = { backgroundColor: token.colorBgContainer };
  const usage = USAGE.map((row) => ({
    ...row,
    values: run.turns.map(({ usage: used }) =>
      !used
        ? null
        : row.key === 'tokens'
          ? used.inputTokens + used.outputTokens
          : used[row.key],
    ),
  }));
  return (
    <div
      role="region"
      aria-label="Map of turns"
      tabIndex={0}
      style={{ overflowX: 'auto', paddingBottom: 4 }}
    >
      <table className="turn-map">
        <thead>
          <tr>
            <th scope="row" style={sticky}>
              <Text type="secondary">Turn and verdict</Text>
            </th>
            {run.turns.map((turn) => {
              const verdict = verdictOf(turn);
              const { background, border } = colors(verdict);
              const active = selected === turn.seq;
              return (
                <th key={turn.id} scope="col">
                  <Tooltip title={turn.decision?.observation.slice(0, 280)}>
                    <button
                      type="button"
                      data-turn={turn.seq}
                      className="turn-block mark-link"
                      aria-current={active ? 'step' : undefined}
                      aria-label={`Open turn ${turn.seq}: ${verdictLabel(verdict)}${turn.final ? ', final answer' : ''}`}
                      onClick={() => onOpen(turn.seq)}
                      style={{
                        backgroundColor: background,
                        borderColor: border,
                        boxShadow: active ? `0 0 0 2px ${token.colorPrimary}` : undefined,
                      }}
                    >
                      <span>
                        <OutcomeIcon outcome={verdict} /> {turn.seq}
                      </span>
                      <span style={{ fontSize: 11 }}>{verdictLabel(verdict)}</span>
                    </button>
                  </Tooltip>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {run.turns.some((t) => t.contextReport?.compaction) && (
            <tr>
              <th scope="row" style={sticky}>
                Context compaction
              </th>
              {run.turns.map((turn) => (
                <td key={turn.id}>
                  {turn.contextReport?.compaction && <CompactionMark turn={turn} onOpen={onOpen} />}
                </td>
              ))}
            </tr>
          )}
          {shown.map((lane) => (
            <tr key={lane.tool}>
              <th scope="row" style={sticky} title={`${lane.tool}: ${lane.total} calls`}>
                <Text type="secondary">{lane.total}×</Text> {lane.tool}
              </th>
              {lane.turns.map(({ count, callId, hosted }, index) => {
                const turn = run.turns[index];
                return (
                  <td key={turn.id}>
                    {count > 0 && (
                      <button
                        type="button"
                        className="call-mark mark-link"
                        aria-label={`Open ${lane.tool} in turn ${turn.seq}: ${count} ${count === 1 ? 'call' : 'calls'}${hosted ? ', resolved by the host' : ''}`}
                        onClick={() => onOpen(turn.seq, callId)}
                        style={{
                          backgroundColor: hosted ? 'transparent' : token.colorPrimaryBg,
                          borderColor: hosted ? token.colorBorder : token.colorPrimaryBorder,
                          borderStyle: hosted ? 'dashed' : 'solid',
                        }}
                      >
                        {count}
                      </button>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
          {rest.length > 0 && (
            <tr>
              <th scope="row" style={sticky} title={rest.map((lane) => lane.tool).join(', ')}>
                <Text type="secondary">
                  {rest.length} more {rest.length === 1 ? 'tool' : 'tools'}
                </Text>
              </th>
              {run.turns.map((turn, index) => {
                const count = rest.reduce((sum, lane) => sum + lane.turns[index].count, 0);
                return <td key={turn.id}>{count > 0 && <Text type="secondary">{count}</Text>}</td>;
              })}
            </tr>
          )}
          {usage.map(({ key, label, format, values }) => {
            const top = Math.max(0, ...values.filter((value) => value !== null));
            // Nothing reported, or only zeros: there is nothing to compare between turns.
            if (!top) return null;
            return (
              <tr key={key}>
                <th scope="row" style={sticky}>
                  <Text type="secondary">
                    {label}, up to {format(top)}
                  </Text>
                </th>
                {values.map((value, index) => (
                  <td key={run.turns[index].id} style={{ verticalAlign: 'bottom' }}>
                    <Tooltip
                      title={
                        value === null
                          ? `Turn ${run.turns[index].seq}: not reported`
                          : `Turn ${run.turns[index].seq}: ${format(value)}`
                      }
                    >
                      <div
                        role="img"
                        aria-label={value === null ? 'Not reported' : format(value)}
                        style={{
                          height: 26,
                          display: 'flex',
                          alignItems: 'end',
                          justifyContent: 'center',
                        }}
                      >
                        {value === null ? (
                          <Text type="secondary">—</Text>
                        ) : (
                          <div
                            style={{
                              width: 20,
                              height: `${Math.max(4, (100 * value) / top)}%`,
                              borderRadius: '3px 3px 0 0',
                              backgroundColor: token.colorPrimary,
                            }}
                          />
                        )}
                      </div>
                    </Tooltip>
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const EXPLANATION = {
  pass: 'Every turn of this run passed',
  review: 'At least one turn needs review, so this run does not count as passed',
  fail: 'At least one turn failed',
  pending: 'This run has no outcome yet',
  cancelled: 'This run was cancelled before it had an outcome',
};

export function RunOverview({
  run,
  billing,
  resultVersion,
  selected,
  onOpen,
  onResult,
}: {
  run: Run;
  billing?: Billing;
  /** The current version of the configurable result, when there is one. */
  resultVersion?: number;
  selected?: number;
  onOpen: OpenTurn;
  onResult: () => void;
}) {
  const { token } = theme.useToken();
  const outcome = outcomeOf(run);
  const calls = run.turns.flatMap((turn) => turn.calls);
  const hosted = calls.filter((call) => call.control).length;
  const issues = run.turns
    .filter((turn) => ['fail', 'review'].includes(verdictOf(turn)))
    .sort((a, b) => Number(verdictOf(b) === 'fail') - Number(verdictOf(a) === 'fail'));
  return (
    <Card style={{ marginBottom: 12 }}>
      <div style={{ display: 'grid', gap: 14, padding: 6 }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px 16px',
          }}
        >
          <Space size={10} wrap>
            <OutcomeTag outcome={outcome} />
            <Text strong>{EXPLANATION[outcome]}</Text>
          </Space>
          <Space size={12} wrap>
            {run.turns.length > 0 && (
              <>
                <VerdictSummary count={countVerdicts([run])} />
                <Text type="secondary">
                  {calls.length} tool {calls.length === 1 ? 'call' : 'calls'}
                  {hosted > 0 && `, ${hosted} resolved by the host`}
                </Text>
              </>
            )}
            {resultVersion !== undefined && (
              <Button size="small" onClick={onResult}>
                See result, version {resultVersion}
              </Button>
            )}
          </Space>
        </div>

        {run.turns.length > 0 && <TurnMap run={run} selected={selected} onOpen={onOpen} />}

        {issues.length > 0 && (
          <div>
            {issues.slice(0, ISSUES).map((turn) => (
              <div
                key={turn.id}
                className="issue-row"
                style={{ borderColor: token.colorBorderSecondary }}
              >
                <Space size={8} wrap>
                  <VerdictTag verdict={verdictOf(turn)} />
                  <button
                    type="button"
                    className="plain-button link mark-link"
                    onClick={() => onOpen(turn.seq)}
                  >
                    Open turn {turn.seq} →
                  </button>
                </Space>
                <div className="clamp">{turn.decision.observation}</div>
              </div>
            ))}
          </div>
        )}
        {issues.length > ISSUES && (
          <Text type="secondary">
            {issues.length - ISSUES} more {issues.length - ISSUES === 1 ? 'turn' : 'turns'} did not
            pass. Select them in the map.
          </Text>
        )}

        {hasBilling(billing) ? (
          <UsageSummary billing={billing} />
        ) : (
          run.turns.length > 0 &&
          !run.turns.some((turn) => turn.usage) && (
            <Text type="secondary">No turn reported cost, tokens or latency.</Text>
          )
        )}
      </div>
    </Card>
  );
}
