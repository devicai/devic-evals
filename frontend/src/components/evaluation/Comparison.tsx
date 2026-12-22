import { useState, type ReactNode } from 'react';
import { Button, Card, Checkbox, Pagination, Select, Space, Tag, theme, Typography } from 'antd';
import { useSearchParams } from 'react-router';
import type { Experiment, ModelMetrics } from '../../api';
import { changes, firstTurnComparison, type Pair } from '../../lib/comparison';
import { formatCost, formatDuration, formatPercent } from '../../lib/format';
import { savings } from '../../lib/evaluation';
import { experimentResult } from '../../lib/visual';
import { PairDetail, RunLink } from './PairDetail';
import { ResponseComparison } from './ResponseComparison';
import './comparison.css';

const { Text } = Typography;
const names = {
  regression: 'Regression',
  improvement: 'Improvement',
  both: 'Both passed',
  neither: 'Neither passed',
};
const filters = {
  all: 'All',
  regression: 'Regressions',
  improvement: 'Improvements',
  both: 'Both passed',
  neither: 'Neither passed',
};
const pageSize = 10;

function Metric({
  title,
  values,
  format,
  rate = false,
}: {
  title: string;
  values: [number | null, number | null];
  format: (n: number | null) => string;
  rate?: boolean;
}) {
  const { token } = theme.useToken();
  const [base, next] = values;
  const delta = base == null || next == null ? null : rate ? next - base : savings(base, next);
  const gain = delta > 0;
  const relative = rate
    ? Math.round(Math.abs(delta) * 10) / 10 + ' pp'
    : formatPercent(Math.abs(delta));
  const label =
    delta === 0
      ? 'No change'
      : rate
        ? (gain ? '+' : '−') + relative
        : relative + (gain ? ' less' : ' more');
  const max = rate ? 100 : Math.max(base ?? 0, next ?? 0);
  return (
    <section className="comparison-metric">
      <div className="comparison-line">
        <Text strong>{title}</Text>
        {delta != null && (
          <Text type={delta === 0 ? 'secondary' : gain ? 'success' : 'danger'}>{label}</Text>
        )}
      </div>
      {values.map((v, i) => (
        <div key={i} className="comparison-line">
          <div
            className="comparison-track"
            aria-hidden
            style={{ background: token.colorFillQuaternary }}
          >
            <div
              style={{
                width: (max && v != null ? (v / max) * 100 : 0) + '%',
                background: i ? token.purple : token.blue,
              }}
            />
          </div>
          <span aria-label={(i ? 'Candidate' : 'Baseline') + ' ' + format(v)}>{format(v)}</span>
        </div>
      ))}
    </section>
  );
}

function Pairs({ experiment, pairs }: { experiment: Experiment; pairs: Pair[] }) {
  const [params, setParams] = useSearchParams();
  const [page, setPage] = useState(1);
  const { token } = theme.useToken();
  const include = params.get('includeArchived') === 'true';
  const selected = changes.find((k) => k === params.get('change')) ?? 'all';
  const active = pairs.filter((p) => !p.candidate.run.archivedAt && !p.baseline.run.archivedAt);
  const shown = include ? pairs : active;
  const repeated = pairs.some((p) => p.baseline.run.repetition > 1);
  const matching = shown.filter((p) => selected === 'all' || p.change === selected);
  const compared = matching.findIndex((p) => p.candidate.run.id === params.get('compare'));
  function select(index: number) {
    const next = new URLSearchParams(params);
    if (index < 0) next.delete('compare');
    else next.set('compare', matching[index].candidate.run.id);
    setPage(Math.floor((index < 0 ? compared : index) / pageSize) + 1);
    setParams(next, { replace: true });
  }
  const currentPage = Math.min(page, Math.max(1, Math.ceil(matching.length / pageSize)));
  const start = (currentPage - 1) * pageSize;
  function update(key: string, value?: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
    setPage(1);
  }
  return (
    <Card size="small">
      <div className="comparison-line" style={{ flexWrap: 'wrap' }}>
        <Text strong>Matched runs</Text>
        {active.length !== pairs.length && (
          <Checkbox
            checked={include}
            onChange={(e) => update('includeArchived', e.target.checked ? 'true' : undefined)}
          >
            Show archived
          </Checkbox>
        )}
      </div>
      <div className="pair-filters" role="group" aria-label="Filter matched runs">
        {(['all', ...changes] as const).map((k) => {
          const count = k === 'all' ? shown.length : shown.filter((p) => p.change === k).length;
          return (
            <Button
              key={k}
              size="small"
              type={selected === k ? 'primary' : 'text'}
              aria-pressed={selected === k}
              disabled={!count && selected !== k}
              onClick={() => update('change', k === 'all' ? undefined : k)}
            >
              {filters[k]} · {count}
            </Button>
          );
        })}
      </div>
      <div className="pair-row pair-heading" style={{ color: token.colorTextSecondary }}>
        <span>Case</span>
        <span>Baseline</span>
        <span>Candidate</span>
        <span>Outcome</span>
        <span>Cost change</span>
        <span />
      </div>
      {matching.slice(start, start + pageSize).map((pair, index) => {
        const { baseline: a, candidate: b, change } = pair;
        const diff = a.total && b.total ? b.total.costUsd - a.total.costUsd : null;
        const name = a.run.caseId + (repeated ? ' #' + a.run.repetition : '');
        return (
          <details
            className="pair"
            key={b.run.id}
            style={{ borderColor: token.colorBorderSecondary }}
          >
            <summary className="pair-row">
              <span className="pair-name">
                <span className="pair-caret" aria-hidden>
                  ›
                </span>
                {name}
                {(a.run.archivedAt || b.run.archivedAt) && <Tag>Archived</Tag>}
              </span>
              <span>
                <span className="pair-mini">Baseline </span>
                <RunLink id={experiment.id} item={a} />
              </span>
              <span>
                <span className="pair-mini">Candidate </span>
                <RunLink id={experiment.id} item={b} />
              </span>
              <Text
                type={
                  change === 'regression'
                    ? 'danger'
                    : change === 'improvement'
                      ? 'success'
                      : 'secondary'
                }
              >
                {names[change]}
              </Text>
              <span>
                <span className="pair-mini">Cost </span>
                {diff == null
                  ? '—'
                  : (diff === 0 ? '' : diff > 0 ? '+' : '−') + formatCost(Math.abs(diff))}
              </span>
              <Button
                type="link"
                size="small"
                aria-label={'Compare responses for ' + name}
                onClick={(event) => {
                  event.preventDefault();
                  select(start + index);
                }}
              >
                Compare
              </Button>
            </summary>
            <PairDetail id={experiment.id} pair={pair} />
          </details>
        );
      })}
      {compared >= 0 && (
        <ResponseComparison
          experiment={experiment}
          pairs={matching}
          index={compared}
          select={select}
        />
      )}
      {!matching.length && <Text type="secondary">No matching pairs</Text>}
      <div className="comparison-line" style={{ marginTop: 10, flexWrap: 'wrap' }}>
        <Text type="secondary">
          A regression means only the baseline passed. Expand a case to compare turns.
        </Text>
        <Pagination
          size="small"
          current={currentPage}
          pageSize={pageSize}
          onChange={setPage}
          total={matching.length}
          hideOnSinglePage
          showSizeChanger={false}
        />
      </div>
    </Card>
  );
}

export function Comparison({
  experiment,
  pairs,
  metrics,
  criteria,
  report,
}: {
  experiment: Experiment;
  pairs: Pair[];
  metrics: [ModelMetrics, ModelMetrics];
  criteria: ReactNode;
  report: ReactNode;
}) {
  const { token } = theme.useToken();
  const [params, setParams] = useSearchParams();
  const [expanded, setExpanded] = useState<'checks' | 'report' | null>(null);
  const [base, next] = metrics;
  const { balance, models } = experiment;
  const required = balance.checks.filter((c) => c.severity !== 'warn');
  const missed = required.filter((c) => !c.passed).length;
  const result = experimentResult(experiment.results);
  const first = firstTurnComparison(pairs);
  const summary = result?.value.summary;
  const heading =
    balance.approved === null
      ? 'Experiment comparison'
      : balance.approved
        ? 'Experiment criteria met'
        : 'Experiment criteria not met';
  return (
    <div className="comparison">
      <Card size="small">
        <div className="comparison-line" style={{ flexWrap: 'wrap' }}>
          <div className="comparison-title">{heading}</div>
          <Space wrap>
            {balance.checks.length > 0 && (
              <Button
                size="small"
                aria-expanded={expanded === 'checks'}
                onClick={() => setExpanded(expanded === 'checks' ? null : 'checks')}
              >
                {missed ? `${missed} of ${required.length} required checks missed` : 'View checks'}
              </Button>
            )}
            {result && (
              <Button
                size="small"
                aria-expanded={expanded === 'report'}
                onClick={() => setExpanded(expanded === 'report' ? null : 'report')}
              >
                Supervisor report
              </Button>
            )}
          </Space>
        </div>
        {typeof summary === 'string' && summary.trim() && experiment.status === 'completed' && (
          <div className="clamp comparison-summary">
            <Text type="secondary">{summary}</Text>
          </div>
        )}
        {expanded && (
          <div style={{ marginTop: 12 }}>{expanded === 'checks' ? criteria : report}</div>
        )}
        <div className="comparison-key">
          <span>
            <i style={{ background: token.blue }} />
            Baseline · <strong>{base.model}</strong>
          </span>
          <span>
            <i style={{ background: token.purple }} />
            Candidate ·{' '}
            {models.length > 2 ? (
              <Select
                aria-label="Candidate configuration"
                size="small"
                value={next.model}
                options={models.slice(1).map((value) => ({ value, label: value }))}
                onChange={(value) => {
                  const p = new URLSearchParams(params);
                  p.set('candidate', value);
                  p.delete('change');
                  setParams(p, { replace: true });
                }}
              />
            ) : (
              <strong>{next.model}</strong>
            )}
          </span>
        </div>
        <div className="comparison-grid">
          <Metric
            title="Pass rate"
            values={[base.passRate, next.passRate]}
            format={formatPercent}
            rate
          />
          <Metric title="Executor cost" values={[base.costUsd, next.costUsd]} format={formatCost} />
          <Metric
            title="Latency p95"
            values={[base.latencyP95Ms, next.latencyP95Ms]}
            format={formatDuration}
          />
        </div>
        {first && (first.higher > 0 || pairs.some((p) => p.candidate.run.turns.length > 1)) && (
          <div className="first-cost" style={{ background: token.colorFillQuaternary }}>
            Turn 1 accounts for <strong>{formatPercent(first.share)}</strong> of candidate cost.
            {first.higher > 0 && (
              <>
                {' '}
                In{' '}
                <strong>
                  {first.higher} of {pairs.length}
                </strong>{' '}
                pairs it cost more than the entire baseline run.
              </>
            )}
          </div>
        )}
      </Card>
      <Pairs key={next.model} experiment={experiment} pairs={pairs} />
    </div>
  );
}
