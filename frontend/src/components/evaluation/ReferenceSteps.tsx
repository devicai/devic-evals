import { Card, Space, Typography } from 'antd';
import type { DatasetInput } from '../../api';
import { JsonView } from './JsonView';

const { Text } = Typography;

/** Recorded tool calls. Step IDs are the ones that supervisors cite as evidence. */
export function ReferenceSteps({
  reference,
}: {
  reference: DatasetInput['references'][number];
}) {
  return (
    <Card title={`Reference ${reference.id}`}>
      {!reference.steps.length && <Text type="secondary">No recorded steps</Text>}
      <Space direction="vertical" size={12} style={{ width: '100%' }}>
        {reference.steps.map((step, index) => (
          <div key={index}>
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
