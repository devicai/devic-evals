import { Typography, theme } from 'antd';
import type { Billing } from '../../api';
import { formatCost, formatNumber } from '../../lib/format';

const { Text } = Typography;
const ROLES = ['executor', 'supervisor', 'combined'] as const;
const LABELS = {
  executor: ['Executor', 'The evaluated assistant'],
  supervisor: ['Supervisor', 'Simulates replies and grades'],
  combined: ['Combined', 'Both together'],
};

/** Whether any part of the bill is known. Null means unknown, and zero is a value. */
export const hasBilling = (billing?: Billing) =>
  Boolean(billing) &&
  ROLES.some((role) => Object.values(billing[role]).some((value) => value !== null));

/** What the assistant and its supervisor used. Unknown totals stay unknown. */
export function UsageSummary({ billing }: { billing?: Billing }) {
  const { token } = theme.useToken();
  if (!billing) return null;
  if (!hasBilling(billing)) {
    return (
      <Text type="secondary">
        Cost, tokens and cache are unknown because usage was not fully reported.
      </Text>
    );
  }
  const { executor, supervisor } = billing;
  const total =
    executor.costUsd !== null && supervisor.costUsd !== null
      ? executor.costUsd + supervisor.costUsd
      : 0;
  const colors = { executor: token.colorPrimary, supervisor: token.purple };
  return (
    <div>
      {total > 0 && (
        <div aria-hidden style={{ display: 'flex', gap: 2, height: 8, marginBottom: 10 }}>
          {(['executor', 'supervisor'] as const)
            .filter((role) => billing[role].costUsd > 0)
            .map((role) => (
              <div
                key={role}
                style={{
                  flex: `${billing[role].costUsd / total} 1 0`,
                  minWidth: 3,
                  borderRadius: 4,
                  backgroundColor: colors[role],
                }}
              />
            ))}
        </div>
      )}
      <div className="result-columns" style={{ gap: '10px 24px' }}>
        {ROLES.map((role) => {
          const meter = billing[role];
          const [label, hint] = LABELS[role];
          const unknown = Object.values(meter).every((value) => value === null);
          return (
            <div key={role}>
              <div>
                {role !== 'combined' && (
                  <span
                    aria-hidden
                    style={{
                      display: 'inline-block',
                      width: 8,
                      height: 8,
                      marginRight: 6,
                      borderRadius: 2,
                      backgroundColor: colors[role],
                    }}
                  />
                )}
                <Text strong>
                  {label} · {formatCost(meter.costUsd)}
                </Text>
              </div>
              <div>
                <Text type="secondary">
                  {unknown
                    ? 'Usage not fully reported'
                    : `${formatNumber(meter.tokens)} tokens · ${formatNumber(meter.cached)} cached`}
                </Text>
              </div>
              <Text type="secondary">{hint}</Text>
            </div>
          );
        })}
      </div>
    </div>
  );
}
