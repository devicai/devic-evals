import { Card, InputNumber, Space, Tag, Typography, theme } from 'antd';
import type { Goals, GoalReport } from '../../api';

const metrics: { key: keyof Goals; label: string; unit: string; detail: string }[] = [
  {
    key: 'maxTotalCostUsd',
    label: 'Total experiment cost',
    unit: 'USD',
    detail: 'Executor and supervisor, including final grading.',
  },
  {
    key: 'minPassRate',
    label: 'Minimum pass rate',
    unit: '%',
    detail: 'Share of runs with every turn passed.',
  },
  {
    key: 'maxMeanMessageLatencyMs',
    label: 'Mean time between messages',
    unit: 'ms',
    detail: 'Between consecutive assistant messages in each run, including simulation.',
  },
  {
    key: 'maxMeanRunDurationMs',
    label: 'Mean run duration',
    unit: 'ms',
    detail: 'From host start to the last assistant message.',
  },
  {
    key: 'maxMeanTokensPerRun',
    label: 'Mean tokens per run',
    unit: 'tokens',
    detail: 'Executor input and output, counting cached tokens once.',
  },
];
const grid = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit,minmax(min(230px,100%),1fr))',
  gap: 12,
};

export function GoalFields({
  value = {},
  onChange,
}: {
  value?: Goals;
  onChange?: (value: Goals) => void;
}) {
  return (
    <div style={grid}>
      {metrics.map(({ key, label, unit, detail }) => (
        <div key={key}>
          <Typography.Text strong>{label}</Typography.Text>
          <InputNumber
            style={{ width: '100%', marginBlock: 5 }}
            aria-label={label}
            prefix={key === 'minPassRate' ? '≥' : '≤'}
            suffix={unit}
            placeholder="No goal"
            value={value[key] ?? null}
            min={0}
            max={key === 'minPassRate' ? 100 : undefined}
            step={key === 'maxTotalCostUsd' ? 0.01 : 1}
            onChange={(v) => {
              const next = { ...value };
              if (v === null) delete next[key];
              else next[key] = v;
              onChange?.(next);
            }}
          />
          <Typography.Text type="secondary">{detail}</Typography.Text>
        </div>
      ))}
    </div>
  );
}

const format = (v: number, unit: string) =>
  v.toLocaleString('en-US', { maximumFractionDigits: unit === 'USD' ? 8 : 2 }) + ' ' + unit;
export function GoalList({ goals, report }: { goals?: Goals; report?: GoalReport }) {
  const { token } = theme.useToken();
  if (!goals || !Object.keys(goals).length)
    return <Typography.Text type="secondary">No goals set</Typography.Text>;
  return (
    <div style={grid}>
      {metrics.map(({ key, label, unit, detail }) => {
        const limit = goals[key];
        if (limit === undefined) return null;
        const check = report?.checks.find((c) => c.metric === key);
        const target = (key === 'minPassRate' ? '≥ ' : '≤ ') + format(limit, unit);
        const state =
          check?.passed == null
            ? report?.status === 'pending'
              ? 'Pending'
              : report?.status === 'cancelled'
                ? 'Cancelled'
                : 'Not measured'
            : check.passed
              ? 'Met'
              : 'Missed';
        return (
          <div
            key={key}
            style={{
              padding: 12,
              borderRadius: token.borderRadiusLG,
              border: '1px solid ' + token.colorBorderSecondary,
            }}
          >
            <Typography.Text strong>{label}</Typography.Text>
            <div style={{ marginBlock: 6 }}>
              <Space wrap>
                <Typography.Text
                  style={{ fontWeight: 600, fontSize: 18, fontVariantNumeric: 'tabular-nums' }}
                >
                  {!report ? target : check?.actual == null ? '—' : format(check.actual, unit)}
                </Typography.Text>
                {report && (
                  <Tag
                    color={state === 'Met' ? 'success' : state === 'Missed' ? 'error' : 'default'}
                  >
                    {state}
                  </Tag>
                )}
              </Space>
            </div>
            {report && <div>Goal {target}</div>}
            <Typography.Text type="secondary">{detail}</Typography.Text>
          </div>
        );
      })}
    </div>
  );
}

export function GoalsCard({ goals, report }: { goals?: Goals; report?: GoalReport }) {
  if (!goals || !Object.keys(goals).length) return null;
  return (
    <Card
      size="small"
      title="Experiment goals"
      extra={
        report && (
          <Tag
            color={
              report.status === 'met' ? 'success' : report.status === 'missed' ? 'error' : 'default'
            }
          >
            {report.status.toUpperCase()}
          </Tag>
        )
      }
    >
      <GoalList goals={goals} report={report} />
      <div style={{ marginTop: 8 }}>
        <Typography.Text type="secondary">
          Includes every run and configuration. Missing measurements remain unknown. Goals do not
          stop execution.
        </Typography.Text>
      </div>
    </Card>
  );
}
