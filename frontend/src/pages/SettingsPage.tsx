import KeyForm from '../components/KeyForm';
import { Alert, Button, Card, Descriptions, Tag, Typography } from 'antd';
import { API_BASE } from '../api';
import { PageHeader } from '../components/PageHeader';
import { useSession } from '../context/SessionContext';

const { Paragraph, Text } = Typography;

const ROLES: Record<string, string> = {
  author: 'Author',
  reader: 'Reader',
  supervisor: 'Supervisor',
  host: 'Host',
};

function Connection() {
  const { session, error, loading, reload } = useSession();
  const scope = Object.entries(session?.scope ?? {});
  return (
    <Card
      title="Connection"
      style={{ maxWidth: 720, marginBottom: 12 }}
      extra={
        <Button size="small" onClick={reload} loading={loading}>
          Check again
        </Button>
      }
    >
      {error && (
        <Alert
          type={error.status === 401 ? 'warning' : 'error'}
          showIcon
          style={{ marginBottom: 12 }}
          message={error.status === 401 ? 'An API key is needed' : 'Could not connect'}
          description={error.message}
        />
      )}
      <Descriptions
        size="small"
        column={1}
        items={[
          {
            key: 'status',
            label: 'Evaluation service',
            children: session ? (
              <Tag color="success">Connected</Tag>
            ) : (
              <Tag>{error ? 'Not connected' : 'Checking'}</Tag>
            ),
          },
          { key: 'path', label: 'Path', children: <Text code>{API_BASE}</Text> },
          ...(session
            ? [
                {
                  key: 'roles',
                  label: 'Roles',
                  children: session.roles.map((role) => (
                    <Tag key={role}>{ROLES[role] ?? role}</Tag>
                  )),
                },
                {
                  key: 'scope',
                  label: 'Scope of the data',
                  children: scope.length
                    ? scope.map(([name, value]) => (
                        <Tag key={name}>
                          {name}: {value}
                        </Tag>
                      ))
                    : 'All the data of this installation',
                },
              ]
            : []),
        ]}
      />
      {session?.readOnlyProxy && (
        <Paragraph type="secondary" style={{ margin: '8px 0 0' }}>
          The server of this page adds its own API key and only allows reading.
        </Paragraph>
      )}
    </Card>
  );
}

function SettingsPage() {
  const { session, hasKey } = useSession();
  // Without authentication, or when the server adds the key, there is nothing to enter.
  const needsKey = hasKey || !session || (session.authenticated && !session.readOnlyProxy);
  return (
    <div style={{ padding: 10 }}>
      <PageHeader title="Settings" details="How this page connects to the evaluation service." />
      <Connection />
      {needsKey && <KeyForm />}
    </div>
  );
}

export default SettingsPage;
