import { Button, Card, Descriptions, Tag, Typography } from 'antd';
import { API_BASE, listExperiments } from '../api';
import { useResource } from '../hooks/useResource';

const { Title, Paragraph, Text } = Typography;

/** The connection is set on the server side, so the browser never holds the API key. */
function SettingsPage() {
  const { data, error, loading, reload } = useResource('connection', (signal) =>
    listExperiments(1, 0, signal),
  );
  return (
    <div style={{ padding: 10 }}>
      <Title level={4} style={{ marginTop: 0 }}>Settings</Title>
      <Paragraph type="secondary">
        This browser only reads experiments. Supervisors use the command line client.
      </Paragraph>
      <Card
        title="Connection"
        style={{ marginTop: 20, maxWidth: 720 }}
        extra={
          <Button size="small" onClick={reload} loading={loading}>
            Check again
          </Button>
        }
      >
        <Descriptions
          size="small"
          column={1}
          items={[
            {
              key: 'status',
              label: 'Evaluation service',
              children: error ? (
                <Text type="danger">{error}</Text>
              ) : data ? (
                <Tag color="success">Connected</Tag>
              ) : (
                <Tag>Checking</Tag>
              ),
            },
            { key: 'path', label: 'Path', children: <Text code>{API_BASE}</Text> },
          ]}
        />
        <Paragraph type="secondary" style={{ marginBottom: 0, marginTop: 8 }}>
          Set <Text code>EVALS_API_URL</Text> and <Text code>EVALS_API_KEY</Text> in
          the process that serves this page, then restart it. The key is added there
          and never reaches the browser.
        </Paragraph>
      </Card>
    </div>
  );
}

export default SettingsPage;
