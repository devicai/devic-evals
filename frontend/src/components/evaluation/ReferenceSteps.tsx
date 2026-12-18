import { Link } from 'react-router';
import { useEffect, useRef } from 'react';
import { Card, Collapse, Space, Tag, Typography, theme } from 'antd';
import type { DatasetInput } from '../../api';
import { JsonView } from './JsonView';

const { Text } = Typography;

/** Recorded tool calls. Step IDs are the ones that supervisors cite as evidence. */
export function ReferenceSteps({
  reference,
  selectedStep,
}: {
  selectedStep?: number;
  reference: DatasetInput['references'][number];
}) {
  const { token } = theme.useToken();
  const target = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!selectedStep) return;
    target.current?.focus({ preventScroll: true });
    target.current?.scrollIntoView({ block: 'center' });
  }, [selectedStep, reference.id]);
  return (
    <Card title={`Reference run ${reference.id}`}>
      {reference.catalogId && (
        <p>
          <Link className="link" to={`/catalogs/${encodeURIComponent(reference.catalogId)}`}>
            Search this reference’s tool catalog →
          </Link>
        </p>
      )}
      <Collapse
        size="small"
        style={{ marginBottom: 14 }}
        items={[
          {
            key: 'prompt',
            label: 'System prompt',
            extra: (
              <Text type="secondary">
                {reference.systemPrompt === undefined
                  ? 'Not recorded'
                  : reference.systemPrompt
                    ? 'Recorded'
                    : 'Empty prompt'}
              </Text>
            ),
            collapsible: reference.systemPrompt ? undefined : 'disabled',
            children: <JsonView label="Reference system prompt" value={reference.systemPrompt} />,
          },
          {
            key: 'tools',
            label: 'Available tools',
            extra: (
              <Text type="secondary">
                {reference.availableTools === undefined
                  ? reference.catalogId
                    ? 'Saved in catalog'
                    : 'Not recorded'
                  : reference.availableTools.length || 'None available'}
              </Text>
            ),
            collapsible: reference.availableTools?.length ? undefined : 'disabled',
            children: (
              <div style={{ display: 'grid', gap: 12 }}>
                {reference.availableTools?.map((tool) => (
                  <div key={tool.name}>
                    <Text strong code>
                      {tool.name}
                    </Text>{' '}
                    <Tag>
                      {reference.steps.some((step) => step.tool === tool.name)
                        ? 'Called'
                        : 'No recorded call'}
                    </Tag>
                    {tool.description && (
                      <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                        {tool.description}
                      </div>
                    )}
                    {tool.inputSchema && (
                      <JsonView value={tool.inputSchema} label={`Input schema for ${tool.name}`} />
                    )}
                  </div>
                ))}
              </div>
            ),
          },
        ]}
      />
      {!reference.steps.length && <Text type="secondary">No recorded steps</Text>}
      <Space direction="vertical" size={12} style={{ width: '100%' }}>
        {reference.steps.map((step, index) => (
          <div
            key={index}
            ref={selectedStep === index + 1 ? target : undefined}
            tabIndex={-1}
            aria-current={selectedStep === index + 1 ? 'step' : undefined}
            style={
              selectedStep === index + 1
                ? {
                    padding: 12,
                    borderRadius: token.borderRadius,
                    background: token.colorPrimaryBg,
                    border: `1px solid ${token.colorPrimaryBorder}`,
                  }
                : undefined
            }
          >
            {selectedStep === index + 1 && (
              <Tag color="blue">Recorded evidence · Step {selectedStep}</Tag>
            )}
            <Text strong>
              {reference.id}:{index + 1}
            </Text>{' '}
            <Text code>{step.tool}</Text>
            {step.control && (
              <Tag color="blue">
                {step.control.kind} · {step.control.names.length} tools · {step.control.source}
              </Tag>
            )}
            <div style={{ marginTop: 4 }}>
              <JsonView
                value={{ args: step.args, output: step.output }}
                label={`Step ${index + 1}`}
                maxHeight={200}
              />
            </div>
          </div>
        ))}
      </Space>
    </Card>
  );
}
