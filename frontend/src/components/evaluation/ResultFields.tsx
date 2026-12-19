import { Card, Typography, theme } from 'antd';
import type { Experiment } from '../../api';
import { formatNumber } from '../../lib/format';
import { summarizeResults } from '../../lib/visual';
import { Meter } from './Meter';

const { Text } = Typography;
const SHOWN = 9;

/**
 * Fields of the run results that can be counted. Their meaning belongs to the schema of the
 * experiment, so this view uses one neutral color and does not say which value is better.
 */
export function ResultFields({ experiment }: { experiment: Experiment }) {
  const { token } = theme.useToken();
  const fields = summarizeResults(experiment.runs, experiment.results);
  if (!fields.length) return null;
  return (
    <Card size="small" title="Fields of the run results">
      <div className="result-columns">
        {fields.slice(0, SHOWN).map((item) => (
          <section key={item.field} aria-label={item.field}>
            <Text strong style={{ overflowWrap: 'anywhere' }}>
              {item.field}
            </Text>
            {item.kind === 'values' ? (
              item.values.map(({ label, count }) => {
                const total = item.values.reduce((sum, value) => sum + value.count, 0);
                return (
                  <div key={label} style={{ marginTop: 6 }}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 8,
                        marginBottom: 3,
                      }}
                    >
                      <span style={{ overflowWrap: 'anywhere' }}>{label}</span>
                      <Text type="secondary" style={{ whiteSpace: 'nowrap' }}>
                        {count} of {total}
                      </Text>
                    </div>
                    <Meter value={(100 * count) / total} />
                  </div>
                );
              })
            ) : (
              <div style={{ marginTop: 6 }}>
                Median {formatNumber(item.median)}
                <div>
                  <Text type="secondary">
                    From {formatNumber(item.min)} to {formatNumber(item.max)} in {item.count}{' '}
                    {item.count === 1 ? 'run' : 'runs'}
                  </Text>
                </div>
              </div>
            )}
            {item.missing > 0 && (
              <div style={{ marginTop: 4, color: token.colorTextSecondary }}>
                Not present in {item.missing} {item.missing === 1 ? 'result' : 'results'}
              </div>
            )}
          </section>
        ))}
      </div>
      <div style={{ marginTop: 10 }}>
        <Text type="secondary">
          {fields.length > SHOWN && `First ${SHOWN} of ${fields.length} fields. `}
          From the current version of each run result. Free text, lists and objects are in the
          Result tab of each run.
        </Text>
      </div>
    </Card>
  );
}
