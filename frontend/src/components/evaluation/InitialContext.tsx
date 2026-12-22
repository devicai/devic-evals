import { useEffect, useRef } from 'react';
import { Link } from '../../navigation';
import { Space, Tag, Typography, theme } from 'antd';
import type { Run } from '../../api';
import { startInfo, toolOrigins } from '../../lib/initialContext';
import { JsonView } from './JsonView';

const { Text } = Typography;

export function ContextSummary({ run }: { run: Run }) {
  const info = startInfo(run);
  const names = [
    ...new Set(run.host?.initialContext?.flatMap((s) => (s.role === 'tool' ? [s.tool] : []))),
  ];
  return (
    <div style={{ marginBottom: 12, overflowWrap: 'anywhere' }}>
      <Space wrap size={[5, 6]}>
        <Tag color={info.kind === 'injected' ? 'gold' : info.kind === 'fresh' ? 'blue' : undefined}>
          {info.label}
        </Tag>
        {info.kind === 'injected' ? (
          <>
            <Text type="secondary">Before turn 1</Text>
            <Link to="?history=1" className="link">
              View injected context →
            </Link>
          </>
        ) : info.kind === 'fresh' ? (
          run.turns.length > 0 && (
            <Link className="link" to={'?turn=' + run.turns[0].seq}>
              View first model response →
            </Link>
          )
        ) : (
          <Text type="secondary">The host did not report how this run started.</Text>
        )}
      </Space>
      {names.length > 0 && (
        <div style={{ marginTop: 5 }}>
          <Text type="secondary">Injected tool results · {names.join(', ')}</Text>
        </div>
      )}
    </div>
  );
}

export function ToolOrigin({ run, tool }: { run: Run; tool: string }) {
  const { injected, calls } = toolOrigins(run, tool);
  return (
    <Space wrap size={[8, 4]}>
      <Text code>{tool}</Text>
      {injected?.map((n) => (
        <Link className="link" key={n} to={'?history=' + n}>
          Injected step {n} →
        </Link>
      ))}
      {calls.map(({ turn, call }) => (
        <Link
          key={turn + ':' + call}
          className="link"
          to={'?' + new URLSearchParams({ turn: String(turn), call })}
        >
          Model call · Turn {turn} →
        </Link>
      ))}
      {!calls.length && <Text type="secondary">No model call in this run</Text>}
    </Space>
  );
}

export function InitialContext({
  run,
  selected,
  loaded,
}: {
  run: Run;
  selected?: number;
  loaded: boolean;
}) {
  const { token } = theme.useToken();
  const target = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!selected || !target.current) return;
    target.current.open = true;
    target.current.scrollIntoView({ block: 'center' });
  }, [selected, loaded]);
  const steps = run.host?.initialContext;
  const info = startInfo(run);
  return (
    <>
      {steps?.length > 0 && (
        <section
          aria-label="Injected context"
          style={{
            padding: 14,
            background: token.colorWarningBg,
            border: '1px dashed ' + token.colorWarningBorder,
            borderRadius: 8,
            minWidth: 0,
          }}
        >
          <Space wrap>
            <Text strong>Before turn 1</Text>
            <Tag color="gold">Injected by host</Tag>
            {run.host?.contextRecoveredAt && <Tag>Reconstructed after the run</Tag>}
          </Space>
          <div style={{ margin: '6px 0 10px' }}>
            The model received these steps as history. They do not count as model actions.
          </div>
          {steps.map((s, i) => (
            <details
              key={i}
              open={steps.length === 1 || selected === i + 1}
              ref={selected === i + 1 ? target : undefined}
              style={{
                padding: '8px 0',
                borderTop: '1px solid ' + token.colorWarningBorder,
                overflowWrap: 'anywhere',
              }}
            >
              <summary style={{ cursor: 'pointer' }}>
                {i + 1} · <Text strong>{s.role === 'tool' ? s.tool : s.role}</Text>{' '}
                <Tag>
                  {s.source === 'synthetic'
                    ? 'Synthetic'
                    : s.source === 'recorded'
                      ? 'Recorded'
                      : 'Origin unknown'}
                </Tag>
              </summary>
              {s.role === 'tool' ? (
                <>
                  <div style={{ marginTop: 8 }}>Injected call arguments</div>
                  <JsonView label="Injected arguments" value={s.args} maxHeight={165} />
                  <div style={{ marginTop: 8 }}>Result supplied to the model before turn 1</div>
                  <JsonView label="Injected tool result" value={s.output} />
                </>
              ) : (
                <JsonView label={'Injected ' + s.role + ' message'} value={s.text} />
              )}
            </details>
          ))}
        </section>
      )}
      <Space wrap>
        <Tag color="blue">Evaluated turns</Tag>
        <Text type="secondary">
          {info.kind === 'injected' ? 'Model actions start here' : info.label}
        </Text>
      </Space>
    </>
  );
}
