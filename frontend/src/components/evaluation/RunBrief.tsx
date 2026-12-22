import type { ReactNode } from 'react';
import { Button, Select, Space, Tag, Typography, theme } from 'antd';
import { Link, useNavigate } from '../../navigation';
import type { Dataset, Run, ResultVersion } from '../../api';
import { configurationLabel } from '../../lib/configurations';
import { outcomeOf, runPath, verdictOf } from '../../lib/visual';
import { assessmentsFor, decisiveTurn, neighboringRun, type Case } from '../../lib/runBrief';
import { isObject as record } from '../../lib/drafts';
import { InitialInput } from './InitialInput';
import { ContextSummary } from './InitialContext';
import { OutcomeIcon, OutcomeTag, outcomeLabel, useOutcomeColors } from './Verdicts';
import { JsonView } from './JsonView';
import './run-brief.css';

const { Text } = Typography;

export function RunPicker({
  id,
  runs,
  run,
  dataset,
}: {
  id: string;
  runs: Run[];
  run: Run;
  dataset?: Dataset;
}) {
  const navigate = useNavigate();
  const choices = runs.filter((r) => !r.archivedAt || r.id === run.id);
  const titles = new Map(dataset?.cases.map((c) => [c.id, c.title]));
  const ids = [...new Set(choices.map((r) => r.caseId))];
  const index = ids.indexOf(run.caseId);
  const change = (caseId: string) => navigate(runPath(id, neighboringRun(choices, run, caseId).id));
  const siblings = choices.filter((r) => r.caseId === run.caseId);
  if (choices.length < 2) return null;
  return (
    <nav className="run-picker" aria-label="Case and run">
      {ids.length > 1 && (
        <Space.Compact>
          <Select
            aria-label="Case"
            showSearch
            optionFilterProp="label"
            value={run.caseId}
            style={{ width: 'min(300px, 51vw)' }}
            onChange={change}
            options={ids.map((value) => ({ value, label: titles.get(value) || value }))}
          />
          <Button
            aria-label="Previous case"
            disabled={!index}
            onClick={() => change(ids[index - 1])}
          >
            ‹
          </Button>
          <Button
            aria-label="Next case"
            disabled={index === ids.length - 1}
            onClick={() => change(ids[index + 1])}
          >
            ›
          </Button>
        </Space.Compact>
      )}
      {siblings.length > 1 && (
        <>
          <Select
            className={siblings.length > 8 ? 'run-select many' : 'run-select'}
            aria-label="Run"
            value={run.id}
            options={siblings.map((r) => ({
              value: r.id,
              label:
                configurationLabel(r) + ' · #' + r.repetition + ' · ' + outcomeLabel(outcomeOf(r)),
            }))}
            onChange={(value) => navigate(runPath(id, value))}
          />
          {siblings.length <= 8 && (
            <div className="run-options">
              {siblings.map((r) => {
                const outcome = outcomeOf(r);
                return (
                  <Link
                    key={r.id}
                    to={runPath(id, r.id)}
                    aria-current={r === run ? 'page' : undefined}
                    title={outcomeLabel(outcome)}
                  >
                    <OutcomeIcon outcome={outcome} />
                    <span className="run-sr">{outcomeLabel(outcome)} </span>
                    {configurationLabel(r)} · #{r.repetition}
                  </Link>
                );
              })}
            </div>
          )}
        </>
      )}
    </nav>
  );
}

function isEmpty(value: unknown) {
  return (
    value == null ||
    (typeof value === 'string' && !value.trim()) ||
    (typeof value === 'object' && !Object.keys(value).length)
  );
}

function Fields({ value, label }: { value: unknown; label: string }) {
  if (isEmpty(value)) return <Text type="secondary">No written expectation provided.</Text>;
  if (Array.isArray(value)) return <JsonView label={label} value={value} maxHeight={165} />;
  if (!record(value)) return <div className="brief-copy">{String(value)}</div>;
  const simple = Object.entries(value).filter(([, v]) => v === null || typeof v !== 'object');
  const nested = Object.keys(value).length - simple.length;
  return (
    <>
      {simple.length > 0 && (
        <dl className="brief-fields">
          {simple.map(([key, v]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{v === null || v === '' ? <Text type="secondary">No value</Text> : String(v)}</dd>
            </div>
          ))}
        </dl>
      )}
      {nested > 0 && (
        <details open={!simple.length}>
          <summary>Full {label.toLowerCase()}</summary>
          <JsonView label={label} value={value} maxHeight={200} />
        </details>
      )}
    </>
  );
}

function Expected({ item, run, result }: { item: Case; run: Run; result?: ResultVersion }) {
  if (!item.expectations?.length)
    return (
      <>
        <Fields value={item.plan} label="Case plan" />
        {!isEmpty(item.plan) && (
          <Text type="secondary">Original case plan · No individual grades</Text>
        )}
      </>
    );
  const grades = assessmentsFor(run, result?.value.assessments);
  return (
    <>
      <ul className="expectations">
        {item.expectations.map((point) => {
          const grade = grades.get(point.id);
          return (
            <li key={point.id}>
              <div>
                {grade?.status === 'met' ? (
                  <Tag color="success">Met</Tag>
                ) : grade?.status === 'not_met' ? (
                  <Tag color="red">Not met</Tag>
                ) : grade?.status === 'unclear' ? (
                  <Tag color="orange">Unclear</Tag>
                ) : (
                  <Tag>Not assessed</Tag>
                )}
              </div>
              <div>
                {point.text}
                {grade?.note && (
                  <div>
                    <Text type="secondary">{grade.note}</Text>
                  </div>
                )}
              </div>
              <Space wrap>
                {grade?.evidence.map(({ turn, call, tool }, i) => (
                  <Link
                    className="link"
                    key={i}
                    to={
                      '?' + new URLSearchParams({ turn: String(turn), ...(call ? { call } : {}) })
                    }
                  >
                    Turn {turn}
                    {tool && ' · ' + tool} ↗
                  </Link>
                ))}
                {grade?.missingEvidence && <Text type="secondary">Evidence unavailable</Text>}
              </Space>
            </li>
          );
        })}
      </ul>
      <Link className="link" to="?tab=case">
        Full plan and references →
      </Link>
    </>
  );
}

function Row({
  title,
  children,
  background,
}: {
  title: string;
  children: ReactNode;
  background?: string;
}) {
  return (
    <section className="brief-row" style={{ background }}>
      <h2>{title}</h2>
      <div>{children}</div>
    </section>
  );
}

export function RunBrief({
  run,
  item,
  dataset,
  result,
  loading,
}: {
  run: Run;
  item?: Case;
  dataset?: Dataset;
  result?: ResultVersion;
  loading: boolean;
}) {
  const { token } = theme.useToken();
  const color = useOutcomeColors();
  const outcome = outcomeOf(run);
  const turn = decisiveTurn(run);
  const n = run.turns.length;
  const total = n === 1 ? '1 turn' : n + ' turns';
  const count = run.turns.filter((t) => verdictOf(t) === outcome).length;
  const explanation = {
    pass: n === 1 ? 'The only turn passed' : `All ${n} turns passed`,
    fail: `${count} of ${total} failed`,
    review: `${count} of ${total} flagged for review`,
    pending: 'Waiting for the run and its verdicts',
    cancelled: 'The run was cancelled',
  }[outcome];
  const summary = result?.value.summary;
  const fields = Object.entries(result?.value ?? {}).filter(
    ([k, v]) =>
      !(k === 'assessments' && item?.expectations?.length) &&
      !(k === 'summary' && typeof v === 'string'),
  );
  const unavailable = (
    <Text type="secondary">{loading ? 'Loading case…' : 'Case unavailable'}</Text>
  );
  return (
    <div className="run-brief" style={{ background: token.colorBgContainer }}>
      <Row title="Case">
        {item && dataset ? (
          <InitialInput key={run.id} item={item} datasetId={dataset.id} maxHeight={154} />
        ) : (
          unavailable
        )}
        <ContextSummary run={run} />
      </Row>
      <Row title="Expected">
        {item ? <Expected item={item} run={run} result={result} /> : unavailable}
      </Row>
      <Row title="Result" background={color(outcome).background}>
        <Space wrap>
          <OutcomeTag outcome={outcome} />
          <strong>{explanation}</strong>
          {turn && (
            <Link className="link" to={'?turn=' + turn.seq}>
              See turn {turn.seq} →
            </Link>
          )}
        </Space>
        {outcome === 'pass' && item && !item.expectations?.length && isEmpty(item.plan) && (
          <Text type="secondary">
            This verdict reflects turn decisions only. The case has no written expectation.
          </Text>
        )}
        {turn?.decision?.observation && (
          <blockquote className="brief-copy" style={{ borderColor: color(outcome).solid }}>
            {turn.decision.observation}
            <footer>
              <Text type="secondary">
                Supervisor · Turn {turn.seq}
                {turn.final ? ' · Final' : ''}
              </Text>
            </footer>
          </blockquote>
        )}
        {typeof summary === 'string' &&
          summary.trim() &&
          summary.trim() !== turn?.decision?.observation?.trim() && (
            <div className="brief-copy">{summary}</div>
          )}
        {fields.length > 0 && (
          <details>
            <summary>Additional result fields · {fields.length}</summary>
            <Fields value={Object.fromEntries(fields)} label="Supervisor result" />
          </details>
        )}
        {result && (
          <Link className="link" to="?tab=result">
            Result history · Version {result.version} →
          </Link>
        )}
      </Row>
    </div>
  );
}
