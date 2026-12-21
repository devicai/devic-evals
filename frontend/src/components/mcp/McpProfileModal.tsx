import { useState } from 'react';
import { Alert, Button, Checkbox, Form, Input, Modal, Space, Switch, Typography } from 'antd';
import {
  createMcpProfile,
  updateMcpProfile,
  type ApiError,
  type McpProfile,
  type McpProfileInput,
  type McpTool,
} from '../../api';
import { nameRules, SubmitError } from '../forms/shared';

const { Text } = Typography;

function ToolGroup({ title, tools }: { title: string; tools: McpTool[] }) {
  if (!tools.length) return null;
  return (
    <div style={{ marginBottom: 12 }}>
      <Text type="secondary" strong>
        {title}
      </Text>
      {tools.map((tool) => (
        <div key={tool.name} style={{ marginTop: 4 }}>
          <Checkbox value={tool.name}>
            <Text code>{tool.name}</Text>
            <div>
              <Text type="secondary">{tool.description}</Text>
            </div>
          </Checkbox>
        </div>
      ))}
    </div>
  );
}

/** Mount it with a new `key` for each profile, so that it starts clean. */
export function McpProfileModal({
  profile,
  tools,
  onClose,
  onSaved,
}: {
  profile?: McpProfile;
  tools: McpTool[];
  onClose: () => void;
  onSaved: (profile: McpProfile) => void;
}) {
  const [form] = Form.useForm<McpProfileInput>();
  const readOnly = Form.useWatch('readOnly', form);
  const [error, setError] = useState<ApiError>();
  const [saving, setSaving] = useState(false);

  const read = tools.filter((tool) => !tool.write);
  const write = tools.filter((tool) => tool.write);
  const known = new Set(tools.map(({ name }) => name));
  const gone = profile?.allowedTools.filter((name) => !known.has(name)) ?? [];
  const offered = (onlyRead: boolean) =>
    new Set((onlyRead ? read : tools).map(({ name }) => name));

  const save = async (values: McpProfileInput) => {
    setError(undefined);
    setSaving(true);
    const body = {
      ...values,
      description: values.description ?? '',
      allowedTools: values.allowedTools.filter((name) =>
        offered(values.readOnly).has(name),
      ),
    };
    try {
      onSaved(
        profile
          ? await updateMcpProfile(profile.id, body)
          : await createMcpProfile(body),
      );
    } catch (reason) {
      setError(reason as ApiError);
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      width={640}
      title={profile ? 'Edit MCP profile' : 'New MCP profile'}
      okText={profile ? 'Save changes' : 'Create profile'}
      onCancel={onClose}
      onOk={form.submit}
      confirmLoading={saving}
      maskClosable={false}
    >
      <Form<McpProfileInput>
        form={form}
        layout="vertical"
        onFinish={save}
        initialValues={
          profile ?? {
            name: '',
            description: '',
            readOnly: true,
            allowedTools: read.map(({ name }) => name),
          }
        }
      >
        <Form.Item label="Name" name="name" rules={nameRules}>
          <Input placeholder="Supervisor agents" />
        </Form.Item>
        <Form.Item
          label="Description"
          name="description"
          rules={[{ max: 2048, message: 'Use 2048 characters or fewer' }]}
        >
          <Input.TextArea autoSize={{ minRows: 1, maxRows: 4 }} />
        </Form.Item>
        <Form.Item
          label="Read-only"
          name="readOnly"
          valuePropName="checked"
          extra="Blocks every tool that changes something."
        >
          <Switch />
        </Form.Item>
        {gone.length > 0 && (
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 12 }}
            message="Some tools of this profile no longer exist"
            description={`They are removed when you save: ${gone.join(', ')}.`}
          />
        )}
        <Form.Item
          label="Allowed tools"
          required
          style={{ marginBottom: 0 }}
        >
          <Space style={{ marginBottom: 8 }}>
            <Button
              size="small"
              onClick={() =>
                form.setFieldValue('allowedTools', [...offered(readOnly)])
              }
            >
              Select all
            </Button>
            <Button
              size="small"
              onClick={() => form.setFieldValue('allowedTools', [])}
            >
              Clear
            </Button>
          </Space>
          <div style={{ maxHeight: 300, overflowY: 'auto' }}>
            <Form.Item
              name="allowedTools"
              noStyle
              dependencies={['readOnly']}
              rules={[
                ({ getFieldValue }) => ({
                  validator: (_, value: string[] = []) =>
                    value.some((name) =>
                      offered(getFieldValue('readOnly')).has(name),
                    )
                      ? Promise.resolve()
                      : Promise.reject(new Error('Choose at least one tool')),
                }),
              ]}
            >
              <Checkbox.Group style={{ display: 'block' }}>
                <ToolGroup title="Read" tools={read} />
                {!readOnly && <ToolGroup title="Write" tools={write} />}
              </Checkbox.Group>
            </Form.Item>
          </div>
        </Form.Item>
      </Form>
      <div style={{ marginTop: 12 }}>
        <SubmitError
          title="The profile was not saved"
          error={error}
          uncertain="It may have been saved anyway. Close this window and look at the list before you try again."
        />
      </div>
    </Modal>
  );
}
