import { InitialContext } from './InitialContext';
import { InitialInput } from './InitialInput';
import { ContextDetail } from './ContextComparison';
import { evidencePath, resolveEvidence, sameOutput } from '../../lib/evidence';
import { useEffect, useRef, type CSSProperties, type ReactNode, type Ref } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { Button, Select } from 'antd';
import { decisiveTurn } from '../../lib/runBrief';
import { verdictOf, compactionEvent } from '../../lib/visual';
import { OutcomeIcon, verdictLabel } from './Verdicts';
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
      title="Recorded response from the dataset"
      content={
        <div style={{ width: 440, maxWidth: '80vw', overflowWrap: 'anywhere' }}>
          <div style={{ marginBottom: 10 }}>
            {matches
              ? 'The supervisor generated a reply identical to this recorded output.'
              : 'The supervisor cited this step and generated a different reply.'}
          </div>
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
      <button
        type="button"
        className="plain-button"
        aria-label={`View recorded response ${id} · ${step.tool} · ${matches ? 'Matches reply' : 'Differs from reply'}`}
      >
        <Tag
          color="blue"
          style={{ cursor: 'pointer', whiteSpace: 'normal', overflowWrap: 'anywhere' }}
        >
          {id} · {step.tool} · {matches ? 'Matches reply' : 'Differs from reply'}
        </Tag>
      </button>
    </Popover>
  );
}

function SimulatedReply({
  reply,
  dataset,
  tool,
  next,
}: {
  reply: Reply;
  dataset?: Dataset;
  tool: string;
  next?: number;
}) {
  return (
    <Entry
      nested
      icon={faArrowTurnDown}
      title={
        <>
          <Text strong>Simulated reply</Text>
          <Text code>{tool}</Text>
          {next && <Text type="secondary">Before turn {next}</Text>}
          <Tag color="purple">
            Generated by supervisor
            {reply.source === 'reference'
              ? ' · Based on references'
              : reply.source === 'synthetic'
                ? ' · Synthetic'
                : ''}
          </Tag>
        </>
      }
    >
      <Space direction="vertical" size={8} style={{ width: '100%' }}>
        <JsonView value={reply.output} label="Simulated reply generated by the supervisor" />
        {reply.evidence?.length ? (
          <Space size={4} wrap>
            <Text type="secondary">Cited dataset evidence</Text>
            {reply.evidence.map((id) => (
              <Evidence key={id} id={id} dataset={dataset} output={reply.output} />
            ))}
          </Space>
        ) : (
          <Text type="secondary">No dataset evidence cited</Text>
        )}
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

function TurnEntries({
  turn,
  dataset,
  callRef,
  next,
  onBack,
}: {
  turn: Turn;
  next?: number;
  dataset?: Dataset;
  /** Set on the call that the address points to. */
  callRef: (id: string) => TargetProps;
  /** Set on the turn that the address points to. */
  onBack?: () => void;
}) {
  const { usage, decision } = turn;
  return (
    <>
      {turn.contextReport && <ContextDetail turn={turn} />}
      <Entry
        icon={faCommentDots}
        title={
          <>
            <Text strong>Assistant, turn {turn.seq}</Text>
            {turn.final && <Tag>{turn.calls.length ? 'Final action' : 'Final answer'}</Tag>}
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
      {turn.calls.map((call) => {
        const reply = decision?.replies.find((item) => item.id === call.id);
        return (
          <div key={call.id} {...callRef(call.id)}>
            <Entry
              nested
              icon={faWrench}
              title={
                <>
                  <Text strong>Tool call</Text>
                  <Tag color="blue">Requested by model · Turn {turn.seq}</Tag>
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
              reply && (
                <SimulatedReply reply={reply} dataset={dataset} tool={call.tool} next={next} />
              )
            )}
          </div>
        );
      })}
      <Entry
        icon={faClipboardCheck}
        title={
          <>
            <Text strong>Supervisor verdict</Text>
            <VerdictTag verdict={decision?.verdict ?? 'pending'} />
          </>
        }
        extra={
          onBack && (
            <button type="button" className="plain-button link mark-link" onClick={onBack}>
              Back to turn list
            </button>
          )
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

interface TargetProps {
  ref?: Ref<HTMLDivElement>;
  tabIndex?: number;
  className?: string;
  'aria-current'?: 'step';
  style: CSSProperties;
}

export interface TimelineTarget {
  turn: number;
  call?: string;
  /** Changes with every request, so that asking again for the same turn scrolls again. */
  request: string;
}

export function Timeline({
  run,
  item,
  dataset,
}: {
  run: Run;
  item?: Dataset['cases'][number];
  dataset?: Dataset;
}) {
  const { token } = theme.useToken();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const history = run.host?.initialContext;
  const historyStep = Number(params.get('history')) || undefined;
  const showHistory = !!history?.[historyStep - 1];
  const all = params.get('all') === '1';
  const target: TimelineTarget = {
    turn: Number(params.get('turn')),
    call: params.get('call') ?? undefined,
    request: location.key,
  };
  const nav = useRef<HTMLElement>(null);
  const onBack = () => {
    const list = nav.current?.querySelector<HTMLElement>('[aria-current=step]');
    (list?.offsetWidth ? list : nav.current?.querySelector('input'))?.focus();
  };
  const element = useRef<HTMLDivElement>(null);
  const seen = useRef<string>(undefined);
  const turn = run.turns.find((item) => item.seq === target.turn);
  const call = turn?.calls.find((item) => item.id === target?.call);
  const request = !showHistory && turn && target.request;
  const historyOnly = !!history?.length && !run.turns.length;
  const active = showHistory ? undefined : (turn ?? decisiveTurn(run) ?? run.turns.at(-1));
  const choices = [
    ...(history?.length
      ? [{ value: 'history', label: 'History before turn 1', item: undefined }]
      : []),
    ...run.turns.map((item) => ({
      value: String(item.seq),
      item,
      label: [
        compactionEvent(item)?.title,
        item.calls.map((c) => c.tool).join(', ') || (item.final ? 'Final answer' : 'Message'),
      ]
        .filter(Boolean)
        .join(' · '),
    })),
  ];
  const selected = showHistory || historyOnly ? 'history' : String(active?.seq);
  const index = choices.findIndex((c) => c.value === selected);
  const query = (value: string, full = all) => {
    const params = new URLSearchParams(value === 'history' ? { history: '1' } : { turn: value });
    if (full) params.set('all', '1');
    return params;
  };
  const go = (value: string) => setParams(query(value), { replace: true });
  useEffect(() => {
    const list = nav.current?.querySelector<HTMLElement>('.turn-list');
    const current = list?.querySelector<HTMLElement>('[aria-current=step]');
    if (current) list.scrollTop = current.offsetTop - list.clientHeight / 2;
  }, [selected]);
  const loaded = dataset !== undefined;

  useEffect(() => {
    if (!request || !element.current) return;
    // The case arrives later and moves the page. Follow only if the reader has not moved on.
    if (seen.current === request && document.activeElement !== element.current) return;
    seen.current = request;
    element.current.focus({ preventScroll: true });
    element.current.scrollIntoView({ block: 'start' });
  }, [request, loaded]);

  const mark = (selected: boolean, style: CSSProperties): TargetProps =>
    selected
      ? {
          ref: element,
          tabIndex: -1,
          className: 'timeline-target',
          'aria-current': 'step',
          style: {
            ...style,
            // Drawn outside the box, so that selecting a turn does not move the page.
            boxShadow: `0 0 0 8px ${token.colorBgContainer}, 0 0 0 10px ${token.colorPrimary}`,
          },
        }
      : { style };

  return (
    <section className="run-events" aria-label="What happened">
      <div className="events-heading">
        <h2>What happened</h2>
        {choices.length > 0 && (
          <Space>
            <Link className="link" replace to={'?' + query(selected, !all)}>
              {all ? 'Show one turn' : 'Show all turns'}
            </Link>
            <Button
              size="small"
              aria-label="Previous turn"
              disabled={index <= 0}
              onClick={() => go(choices[index - 1].value)}
            >
              ‹
            </Button>
            <Button
              size="small"
              aria-label="Next turn"
              disabled={index < 0 || index >= choices.length - 1}
              onClick={() => go(choices[index + 1].value)}
            >
              ›
            </Button>
          </Space>
        )}
      </div>
      <div className={choices.length ? 'turn-layout' : ''}>
        {choices.length > 0 && (
          <nav ref={nav} aria-label="Turns" className="turn-choices">
            <div className="turn-list">
              {choices.map(({ item, value, label }) => {
                const verdict = item ? verdictOf(item) : undefined;
                const description = item
                  ? item.seq + '. ' + label + ' · ' + verdictLabel(verdict)
                  : label;
                return (
                  <Link
                    key={value}
                    replace
                    to={'?' + query(value)}
                    aria-current={value === selected ? 'step' : undefined}
                    aria-label={description}
                    title={description}
                  >
                    {item && <span>{item.seq}</span>}
                    <span className="turn-name">{label}</span>
                    {item && <OutcomeIcon size={13} outcome={verdict} />}
                  </Link>
                );
              })}
            </div>
            <Select
              className="turn-select"
              aria-label="Turn"
              value={selected}
              onChange={go}
              options={choices.map(({ item, label, value }) => ({
                value,
                label: item
                  ? item.seq + '. ' + label + ' · ' + verdictLabel(verdictOf(item))
                  : label,
              }))}
            />
          </nav>
        )}
        <div className="turn-content">
          {all && item && dataset && (
            <Entry icon={faRightToBracket} title={<Text strong>Initial input</Text>}>
              <InitialInput key={run.id} item={item} datasetId={dataset.id} />
            </Entry>
          )}
          {(all || showHistory || historyOnly) && (
            <InitialContext run={run} selected={historyStep} loaded={loaded} />
          )}
          {run.turns.map(
            (item, index) =>
              (all || item === active) && (
                <section
                  key={item.id}
                  aria-label={`Turn ${item.seq}`}
                  {...mark(item === turn && !call, {
                    display: 'grid',
                    gap: 12,
                    paddingTop: 16,
                    borderTop: `1px solid ${token.colorBorderSecondary}`,
                  })}
                >
                  <TurnEntries
                    turn={item}
                    next={run.turns[index + 1]?.seq}
                    dataset={dataset}
                    onBack={item === active ? onBack : undefined}
                    callRef={(id) =>
                      mark(item === turn && id === call?.id, { display: 'grid', gap: 12 })
                    }
                  />
                </section>
              ),
          )}
          {!run.turns.length && <Text type="secondary">The assistant has not answered yet</Text>}
        </div>
      </div>
    </section>
  );
}
