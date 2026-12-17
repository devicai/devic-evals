import { Space, Tag, Tooltip } from 'antd';
import type { ExperimentStatus, RunStatus, Verdict } from '../../api';
import type { VerdictCount } from '../../lib/evaluation';

const STATUS: Record<ExperimentStatus | RunStatus, [string, string]> = {
  ready: ['default', 'Ready'],
  running: ['blue', 'Running'],
  waiting: ['orange', 'Waiting for supervisor'],
  grading: ['orange', 'Grading'],
  completed: ['success', 'Completed'],
  review_required: ['orange', 'Review required'],
  cancelled: ['default', 'Cancelled'],
};

export function StatusTag({ status }: { status: ExperimentStatus | RunStatus }) {
  const [color, label] = STATUS[status] ?? ['default', status];
  return <Tag color={color}>{label}</Tag>;
}

const VERDICT: Record<Verdict | 'pending', [string, string]> = {
  pass: ['success', 'Pass'],
  review: ['orange', 'Review'],
  fail: ['red', 'Fail'],
  pending: ['default', 'Pending'],
};

export function VerdictTag({ verdict }: { verdict: Verdict | 'pending' }) {
  const [color, label] = VERDICT[verdict] ?? ['default', verdict];
  return <Tag color={color}>{label}</Tag>;
}

/** How many turns got each verdict. Verdicts without turns are left out. */
export function VerdictSummary({ count }: { count: VerdictCount }) {
  const present = (Object.keys(VERDICT) as (Verdict | 'pending')[]).filter(
    (verdict) => count[verdict] > 0,
  );
  if (!present.length) return <>—</>;
  return (
    <Tooltip title="Turns by verdict">
      <Space size={0} wrap>
        {present.map((verdict) => (
          <Tag key={verdict} color={VERDICT[verdict][0]}>
            {count[verdict]} {VERDICT[verdict][1].toLowerCase()}
          </Tag>
        ))}
      </Space>
    </Tooltip>
  );
}

export const BaselineTag = () => (
  <Tooltip title="The other models are compared with this one">
    <Tag color="blue">Baseline</Tag>
  </Tooltip>
);
