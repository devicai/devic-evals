import { Link } from 'react-router';
import { evidencePath, resolveEvidence, sameOutput } from '../../lib/evidence';
import type { ReactNode } from 'react';
import { Popover, Space, Tag, Typography, theme } from 'antd';
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  faArrowTurnDown,
  faClipboardCheck,
  faCommentDots,
  faRightToBracket,
  faWrench,
} from '@fortawesome/free-solid-svg-icons';
import type { Dataset, Reply, Run, Turn } from '../../api';
import { formatCost, formatDuration, formatNumber } from '../../lib/format';
import { JsonView } from './JsonView';
import { VerdictTag } from './Tags';

const { Text } = Typography;

function Entry({
  icon,
  title,
  extra,
  nested,
  children,
}: {
  icon: IconDefinition;
  title: ReactNode;
  extra?: ReactNode;
  nested?: boolean;
  children?: ReactNode;
}) {
  const { token } = theme.useToken();
  return (
    <div style={{ display: 'flex', gap: 8, marginLeft: nested ? 32 : 0 }}>
      <div
        aria-hidden
        style={{
          width: 24,
          height: 24,
          flexShrink: 0,
          display: 'grid',
          placeItems: 'center',
          borderRadius: '50%',
          color: token.colorTextSecondary,
          backgroundColor: token.colorFillTertiary,
        }}
      >
        <FontAwesomeIcon icon={icon} style={{ fontSize: 12 }} />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 8,
            justifyContent: 'space-between',
            minHeight: 24,
            alignItems: 'center',
            marginBottom: 4,
          }}
        >
          <Space size={8} wrap>
            {title}
          </Space>
          {extra}
        </div>
        {children}
      </div>
    </div>
  );
}

function Evidence({ id, dataset, output }: { id: string; dataset?: Dataset; output: unknown }) {
  const source = dataset && resolveEvidence(dataset, id);
  if (!source)
    return (
      <Tag>
        {id} · {dataset ? 'Step not found' : 'Dataset unavailable'}
      </Tag>
    );
  const { reference, position, step } = source;
  const matches = sameOutput(step.output, output);
  return (
    <Popover
      trigger="click"
      title="Recorded tool response"
      content={
        <div style={{ width: 440, maxWidth: '80vw', overflowWrap: 'anywhere' }}>
          <div>
            <Text type="secondary">Dataset </Text>
            {dataset.name}
          </div>
          <div>
            <Text type="secondary">Reference run </Text>
            <Text code>{reference.id}</Text>
          </div>
          <div style={{ marginBottom: 10 }}>
            Step {position} of {reference.steps.length} · <Text code>{step.tool}</Text>
          </div>
          <Text type="secondary">Recorded arguments</Text>
          <JsonView value={step.args} label="Recorded arguments" maxHeight={140} />
          <div style={{ marginTop: 8 }}>
            <Text type="secondary">Recorded output</Text>
          </div>
          <JsonView value={step.output} label="Recorded output" maxHeight={220} />
          <div style={{ marginTop: 10 }}>
            <Link className="link" to={evidencePath(dataset.id, id)}>
              View step {position} in the dataset →
            </Link>
          </div>
        </div>
      }
    >
      <button type="button" className="plain-button" aria-label={`View recorded response ${id}`}>
        <Tag
          color="blue"
          style={{ cursor: 'pointer', whiteSpace: 'normal', overflowWrap: 'anywhere' }}
        >
          {id} · {step.tool} · {matches ? 'Same output' : 'Different output'}
        </Tag>
      </button>
    </Popover>
  );
}

function SimulatedReply({ reply, dataset }: { reply: Reply; dataset?: Dataset }) {
  return (
    <Entry nested icon={faArrowTurnDown} title={<Text strong>Simulated reply</Text>}>
      <Space direction="vertical" size={8} style={{ width: '100%' }}>
        <JsonView value={reply.output} label="Simulated reply" />
        <div>
          <Text type="secondary">Recorded evidence </Text>
          {reply.evidence?.length
            ? reply.evidence.map((id) => (
                <Evidence key={id} id={id} dataset={dataset} output={reply.output} />
              ))
            : 'none cited'}
        </div>
        {reply.assessment && (
          <div>
            <Text type="secondary">Assessment</Text>
            <JsonView value={reply.assessment} label="Assessment" maxHeight={160} />
          </div>
        )}
      </Space>
    </Entry>
  );
}

function TurnEntries({ turn, dataset }: { turn: Turn; dataset?: Dataset }) {
  const { usage, decision } = turn;
  return (
    <>
      <Entry
        icon={faCommentDots}
        title={
          <>
            <Text strong>Assistant, turn {turn.seq}</Text>
            {turn.final && <Tag>Final answer</Tag>}
          </>
        }
        extra={
          <Text type="secondary">
            {usage
              ? `${formatNumber(usage.inputTokens)} in (${formatNumber(usage.cachedTokens)} cached), ${formatNumber(usage.outputTokens)} out, ${formatCost(usage.costUsd)}, ${formatDuration(usage.latencyMs)}`
              : 'Usage not reported'}
          </Text>
        }
      >
        {turn.text ? (
          <JsonView value={turn.text} label="Assistant message" maxHeight={480} />
        ) : (
          <Text type="secondary">No text</Text>
        )}
      </Entry>
      {turn.visibleTools && (
        <details>
          <summary style={{ cursor: 'pointer' }}>
            Tools in context · {turn.visibleTools.length}
          </summary>
          <Space wrap>
            {turn.visibleTools.map((name) => (
              <Tag key={name}>{name}</Tag>
            ))}
          </Space>
        </details>
      )}
      {turn.catalogId && (
        <Link className="link" to={`/catalogs/${encodeURIComponent(turn.catalogId)}`}>
          Explore available tools →
        </Link>
      )}
      {turn.calls.map((call) => {
        const reply = decision?.replies.find((item) => item.id === call.id);
        return (
          <div key={call.id} style={{ display: 'grid', gap: 12 }}>
            <Entry
              nested
              icon={faWrench}
              title={
                <>
                  <Text strong>Tool call</Text>
                  <Text code>{call.tool}</Text>
                </>
              }
            >
              <JsonView value={call.args} label="Tool call arguments" />
            </Entry>
            {call.control ? (
              <Entry
                nested
                icon={faArrowTurnDown}
                title={
                  <>
                    <Text strong>
                      {call.control.kind === 'search'
                        ? 'Discovery results'
                        : call.control.kind === 'load'
                          ? 'Tool load'
                          : 'Tool removal'}
                    </Text>
                    <Tag color="cyan">{call.control.source}</Tag>
                  </>
                }
              >
                <Space wrap>
                  {call.control.names.map((n) => (
                    <Tag key={n}>{n}</Tag>
                  ))}
                </Space>
                <JsonView label="Host output" value={call.control.output} />
                {reply?.assessment && <JsonView label="Assessment" value={reply.assessment} />}
              </Entry>
            ) : (
              reply && <SimulatedReply reply={reply} dataset={dataset} />
            )}
          </div>
        );
      })}
      <Entry
        icon={faClipboardCheck}
        title={
          <>
            <Text strong>Supervisor</Text>
            <VerdictTag verdict={decision?.verdict ?? 'pending'} />
          </>
        }
      >
        <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          {decision?.observation ?? <Text type="secondary">This turn has no decision yet</Text>}
        </div>
        {decision?.patch && (
          <div style={{ marginTop: 8 }}>
            <Text type="secondary">Changes to the simulated state</Text>
            <JsonView value={decision.patch} label="State changes" maxHeight={160} />
          </div>
        )}
      </Entry>
    </>
  );
}

export function Timeline({ run, input, dataset }: { run: Run; input: unknown; dataset?: Dataset }) {
  const { token } = theme.useToken();
  return (
    <div style={{ display: 'grid', gap: 16, maxWidth: 960 }}>
      {input !== undefined && (
        <Entry icon={faRightToBracket} title={<Text strong>Initial input</Text>}>
          <JsonView value={input} label="Initial input" />
        </Entry>
      )}
      {run.turns.map((turn) => (
        <section
          key={turn.id}
          aria-label={`Turn ${turn.seq}`}
          style={{
            display: 'grid',
            gap: 12,
            paddingTop: 16,
            borderTop: `1px solid ${token.colorBorderSecondary}`,
          }}
        >
          <TurnEntries turn={turn} dataset={dataset} />
        </section>
      ))}
      {!run.turns.length && <Text type="secondary">The assistant has not answered yet</Text>}
    </div>
  );
}
