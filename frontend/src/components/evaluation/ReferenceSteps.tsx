import { useEffect, useRef } from 'react';
import { Card, Space, Tag, Typography, theme } from 'antd';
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
      {!reference.steps.length && <Text type="secondary">No recorded steps</Text>}
      <Space direction="vertical" size={12} style={{ width: '100%' }}>
        {reference.steps.map((step, index) => (
          <div
            key={index}
            ref={selectedStep === index + 1 ? target : undefined}
            tabIndex={-1}
            aria-current={selectedStep === index + 1 ? 'step' : undefined}
            style={selectedStep === index + 1 ? {
              padding: 12,
              borderRadius: token.borderRadius,
              background: token.colorPrimaryBg,
              border: `1px solid ${token.colorPrimaryBorder}`,
            } : undefined}
          >
            {selectedStep === index + 1 && <Tag color="blue">Recorded evidence · Step {selectedStep}</Tag>}
            <Text strong>
              {reference.id}:{index + 1}
            </Text>{' '}
            <Text code>{step.tool}</Text>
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
