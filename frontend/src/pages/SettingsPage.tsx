import { useState } from 'react';
import { Alert, App, Button, Card, Descriptions, Form, Input, Space, Tag, Typography } from 'antd';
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

function KeyForm() {
  const { message } = App.useApp();
  const { hasKey, setKey, loading } = useSession();
  const [draft, setDraft] = useState('');

  const save = () => {
    const key = draft.trim();
    // Browsers refuse to send other characters in a header.
    if (!/^[\x21-\x7e]+$/.test(key)) {
      message.error('The API key has characters that are not valid');
      return;
    }
    setKey(key);
    setDraft('');
  };

  return (
    <Card title="API key" style={{ maxWidth: 720 }}>
      <Form layout="vertical" onFinish={save}>
        <Form.Item
          label={hasKey ? 'Replace the API key' : 'API key'}
          htmlFor="api-key"
          extra="It is kept in this tab until you close it or log out. It is only sent to this site."
        >
          <Input.Password
            id="api-key"
            autoComplete="off"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
        </Form.Item>
        <Space>
          <Button
            type="primary"
            htmlType="submit"
            disabled={!draft.trim()}
            loading={loading}
          >
            Use this key
          </Button>
          {hasKey && (
            <Button danger onClick={() => setKey('')}>
              Forget the key
            </Button>
          )}
        </Space>
      </Form>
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
