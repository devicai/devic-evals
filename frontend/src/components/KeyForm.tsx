import { useEffect, useRef, useState } from 'react';
import { Alert, App, Button, Card, Checkbox, Form, Input, Space, Typography } from 'antd';
import { ApiError, apiKey, getSession } from '../api';
import { useSession } from '../context/SessionContext';

export default function KeyForm({ title = 'API key' }: { title?: string }) {
  const { message } = App.useApp();
  const { session, hasKey, setKey, loading } = useSession();
  const [draft, setDraft] = useState('');
  const [remember, setRemember] = useState(apiKey.remembered);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  const save = async () => {
    const key = draft.trim();
    if (!/^[\x21-\x7e]+$/.test(key)) {
      setError('The API key has characters that are not valid.');
      return;
    }
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setError('');
    setChecking(true);
    try {
      const result = await getSession(controller.signal, key);
      if (controller.signal.aborted) return;
      if (!result.authenticated || result.readOnlyProxy) {
        setError('This service does not use a browser API key.');
        return;
      }
      setKey(key, remember);
      message.success(remember ? 'API key saved in this browser' : 'Connected for this tab');
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(reason instanceof ApiError ? reason.message : 'Could not save the key. Check your browser storage settings.');
      }
    } finally {
      if (!controller.signal.aborted) setChecking(false);
    }
  };

  return (
    <Card title={title} style={{ maxWidth: 720 }}>
      <Form layout="vertical" onFinish={save} disabled={checking || loading}>
        {error && <Alert showIcon type="error" message={error} style={{ marginBottom: 16 }} />}
        <Form.Item
          label={hasKey ? 'Replace the API key' : 'API key'}
          htmlFor="api-key"
          extra={session && hasKey && (apiKey.remembered()
            ? 'The current key is saved in this browser.'
            : 'The current key is only available in this tab.')}
        >
          <Input.Password
            id="api-key"
            autoComplete="off"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
        </Form.Item>
        <Form.Item>
          <Checkbox checked={remember} onChange={(event) => setRemember(event.target.checked)}>
            Remember on this browser
          </Checkbox>
          <div>
            <Typography.Text type="secondary">
              {remember
                ? 'All tabs on this site can use the key until you log out. Only use this on a trusted device.'
                : 'Only this tab will use the key. Closing it ends the session.'}
            </Typography.Text>
          </div>
        </Form.Item>
        <Space wrap>
          <Button type="primary" htmlType="submit" disabled={!draft.trim() || loading} loading={checking}>
            Use this key
          </Button>
          {hasKey && <Button danger onClick={() => setKey('')}>Forget the key</Button>}
        </Space>
      </Form>
    </Card>
  );
}
