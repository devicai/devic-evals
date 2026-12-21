import { Card, Table, Tag, Typography, Space, Tooltip, theme } from 'antd';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  faCompress,
  faTriangleExclamation,
  faCircleXmark,
} from '@fortawesome/free-solid-svg-icons';
import { compactionEvent } from '../../lib/visual';
import type { ContextVariant, Experiment, Turn } from '../../api';
import { formatCost, formatDuration, formatNumber } from '../../lib/format';
import { JsonView } from './JsonView';

export function Policy({ variant }: { variant: ContextVariant }) {
  const c = variant.compaction,
    o = variant.offload;
  return (
    <div style={{ maxWidth: 650 }}>
      <div>
        <strong>Compaction</strong> ·{' '}
        {!c
          ? 'Agent default'
          : !c.enabled
            ? 'Disabled'
            : [
                c.model || 'Executor model',
                c.outputFormat || 'json',
                formatNumber(c.triggerTokens) + ' token trigger',
                'keep ' +
                  (c.keepRecentTurns ?? 3) +
                  (c.unit === 'exchange' ? ' steps' : ' user turns'),
              ].join(' · ')}
      </div>
      <div>
        <strong>Offload</strong> ·{' '}
        {!o
          ? 'Agent default'
          : !o.enabled
            ? 'Disabled'
            : [
                'keep ' + o.keepTurns + (o.unit === 'exchange' ? ' steps' : ' user turns'),
                o.replacement,
              ].join(' · ')}
      </div>
      <details>
        <summary style={{ cursor: 'pointer' }}>Full policy and prompts</summary>
        <JsonView label="Context settings" value={variant} maxHeight={300} />
      </details>
    </div>
  );
}

export function ContextComparison({ experiment }: { experiment: Experiment }) {
  if (!experiment.contextVariants?.length) return null;
  const rows = experiment.models.map((model) => {
    const runs = experiment.runs.filter((r) => r.model === model);
    const variant = experiment.contextVariants.find((v) => v.id === runs[0]?.contextVariantId);
    const reports = runs.flatMap((r) =>
      r.turns.flatMap((t) => (t.contextReport ? [t.contextReport] : [])),
    );
    const checkpoints = reports.flatMap((r) => (r.compaction ? [r.compaction] : []));
    const mean = (key: 'beforeTokens' | 'afterTokens') =>
      reports.length ? Math.round(reports.reduce((n, r) => n + r[key], 0) / reports.length) : null;
    const applied = checkpoints.filter((c) => c.status === 'applied').length;
    const offloaded = reports.filter((r) => r.offloadedMessages > 0).length;
    const missed =
      !!reports.length &&
      ((variant?.compaction?.enabled && !applied) || (variant?.offload?.enabled && !offloaded));
    return {
      model,
      variant,
      applied,
      offloaded,
      missed,
      issues: checkpoints.length - applied,
      before: mean('beforeTokens'),
      after: mean('afterTokens'),
      cost: checkpoints.every((c) => c.usage)
        ? checkpoints.reduce((n, c) => n + c.usage.costUsd, 0)
        : null,
    };
  });
  return (
    <Card title="Context management" size="small">
      <Table
        dataSource={rows}
        rowKey="model"
        size="small"
        pagination={false}
        scroll={{ x: 'max-content' }}
        expandable={{ expandedRowRender: (r) => r.variant && <Policy variant={r.variant} /> }}
        columns={[
          {
            title: 'Configuration',
            render: (_, r) => (
              <Space wrap>
                {r.model}
                {r.missed && <Tag color="warning">Policy not exercised</Tag>}
              </Space>
            ),
          },
          {
            title: 'Mean history tokens',
            render: (_, r) =>
              r.before == null ? '—' : formatNumber(r.before) + ' → ' + formatNumber(r.after),
          },
          {
            title: 'Compactions',
            render: (_, r) => (
              <Space>
                {r.applied}
                {r.issues > 0 && <Tag color="warning">{r.issues} degraded or failed</Tag>}
              </Space>
            ),
          },
          {
            title: 'Compactor cost',
            render: (_, r) =>
              r.before == null ? '—' : r.cost == null ? 'Unknown' : formatCost(r.cost),
          },
          { title: 'Steps with offload', dataIndex: 'offloaded' },
        ]}
      />
      <Typography.Text type="secondary">
        History tokens are estimated before and after context management. Executor totals already
        include compaction. Expand a row to inspect the policy.
      </Typography.Text>
    </Card>
  );
}

function useCompactionStyle(turn: Turn) {
  const { token } = theme.useToken();
  const event = compactionEvent(turn);
  if (!event) return;
  const styles = {
    applied: [faCompress, token.colorText, token.colorInfoBg, token.blue6],
    failed: [faCircleXmark, token.colorErrorText, token.colorErrorBg, token.colorErrorBorder],
    degraded: [
      faTriangleExclamation,
      token.colorWarningText,
      token.colorWarningBg,
      token.colorWarningBorder,
    ],
  } as const;
  const [icon, color, backgroundColor, borderColor] = styles[event.status];
  return { ...event, icon, style: { color, backgroundColor, borderColor } };
}

export function CompactionMark({ turn, onOpen }: { turn: Turn; onOpen: (seq: number) => void }) {
  const event = useCompactionStyle(turn);
  if (!event) return null;
  const label = event.title + ' · ' + event.timing;
  return (
    <Tooltip title={label}>
      <button
        type="button"
        className="call-mark mark-link"
        aria-label={'Open ' + label}
        style={event.style}
        onClick={() => onOpen(turn.seq)}
      >
        <FontAwesomeIcon icon={event.icon} />
      </button>
    </Tooltip>
  );
}

export function ContextDetail({ turn }: { turn: Turn }) {
  const event = useCompactionStyle(turn);
  const report = turn.contextReport;
  if (!report) return null;
  const c = report.compaction;
  const history = (
    <Space wrap size={[8, 4]}>
      <Typography.Text strong>{event ? 'Estimated history' : 'Context'}</Typography.Text>
      <span style={{ fontVariantNumeric: 'tabular-nums' }}>
        {formatNumber(report.beforeTokens)} → {formatNumber(report.afterTokens)} tokens
      </span>
      {report.offloadedMessages > 0 && (
        <Tag color="cyan">{report.offloadedMessages} messages offloaded</Tag>
      )}
      {report.skip && !event && <Typography.Text type="secondary">{report.skip}</Typography.Text>}
    </Space>
  );
  const details = (
    <details>
      <summary style={{ cursor: 'pointer' }}>
        {event
          ? c?.preview
            ? 'View checkpoint and measurements'
            : 'View context measurements'
          : history}
      </summary>
      {c?.preview && (
        <>
          <strong>Checkpoint preview</strong>
          <JsonView label="Checkpoint preview" value={c.preview} />
        </>
      )}
      {report.injectedPreview && (
        <>
          <strong>Replacement preview</strong>
          <JsonView label="Replacement preview" value={report.injectedPreview} />
        </>
      )}
      <JsonView label="Context measurements" value={report} maxHeight={250} />
    </details>
  );
  if (!event || !c) return details;
  return (
    <aside
      aria-label={event.title + ' · ' + event.timing}
      style={{
        border: '1px solid',
        borderLeftWidth: 4,
        ...event.style,
        borderRadius: 8,
        padding: '12px 16px',
        display: 'grid',
        gap: 6,
        gridTemplateColumns: 'minmax(0, 1fr)',
        overflowWrap: 'anywhere',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 6,
        }}
      >
        <Space size={8} wrap>
          <FontAwesomeIcon icon={event.icon} />
          <strong style={{ fontSize: 16 }}>{event.title}</strong>
          <span>· {event.timing}</span>
        </Space>
        <Space size={[12, 0]} wrap>
          {[
            c.model,
            c.usage && formatNumber(c.usage.inputTokens + c.usage.outputTokens) + ' tokens',
            c.usage ? formatCost(c.usage.costUsd) : 'Cost unknown',
            c.usage && formatDuration(c.usage.latencyMs),
          ]
            .filter(Boolean)
            .map((value, index) => (
              <Typography.Text key={index}>{value}</Typography.Text>
            ))}
        </Space>
      </div>
      {history}
      {details}
    </aside>
  );
}
