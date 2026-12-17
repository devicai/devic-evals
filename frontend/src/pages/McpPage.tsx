import { useState } from 'react';
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Empty,
  Form,
  Popconfirm,
  Result,
  Row,
  Segmented,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faPen, faPlug, faPlus, faTrash } from '@fortawesome/free-solid-svg-icons';
import {
  deleteMcpProfile,
  listMcpProfiles,
  listMcpTools,
  type ApiError,
  type McpProfile,
} from '../api';
import { JsonView } from '../components/evaluation/JsonView';
import { ResourceState } from '../components/evaluation/ResourceState';
import { CLIENTS, mcpUrl, snippet, type Client } from '../components/mcp/connection';
import { McpProfileModal } from '../components/mcp/McpProfileModal';
import { PageHeader } from '../components/PageHeader';
import { useSession } from '../context/SessionContext';
import { useResource } from '../hooks/useResource';
import { formatDate } from '../lib/format';

const { Text, Paragraph } = Typography;

const WHERE: Record<Client, string> = {
  claude: 'Save this as .mcp.json in your project, or add it to the one you have.',
  codex: 'Add this to ~/.codex/config.toml.',
  other: 'Use these values in any client that supports remote MCP servers.',
};

function Connection({
  profiles,
  selected,
  onSelect,
}: {
  profiles: McpProfile[];
  selected?: string;
  onSelect: (id?: string) => void;
}) {
  const { session } = useSession();
  const [client, setClient] = useState<Client>('claude');
  const profile = profiles.find(({ id }) => id === selected);
  const url = mcpUrl(window.location.origin, profile?.id);

  return (
    <Card title="Connect an agent" style={{ marginBottom: 12 }}>
      <Form layout="vertical">
        <Form.Item
          label="Access"
          htmlFor="mcp-access"
          extra={
            profile
              ? 'This address only offers the tools of the profile.'
              : 'This address offers every tool that the API key allows.'
          }
        >
          <Select
            id="mcp-access"
            style={{ maxWidth: 400 }}
            value={profile?.id ?? ''}
            onChange={(id) => onSelect(id || undefined)}
            options={[
              { value: '', label: 'All tools' },
              ...profiles.map(({ id, name }) => ({ value: id, label: name })),
            ]}
          />
        </Form.Item>
        <Form.Item label="Address">
          <JsonView value={url} label="Address" />
        </Form.Item>
      </Form>
      {session.readOnlyProxy && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          message="MCP does not work through this page"
          description="This page is served in read-only mode. Replace the start of the address with the one of the evaluation service."
        />
      )}
      <Segmented<Client>
        aria-label="Client"
        value={client}
        onChange={setClient}
        options={[...CLIENTS]}
      />
      <Paragraph type="secondary" style={{ margin: '8px 0' }}>
        {WHERE[client]}
      </Paragraph>
      <JsonView value={snippet(client, url, session)} label="Configuration" />
      <ul style={{ margin: '8px 0 0', paddingLeft: 16 }}>
        {session.authenticated && client !== 'other' && (
          <li>
            Set <Text code>EVALS_API_KEY</Text> in the environment of the agent. Do not
            write the key in the file.
          </li>
        )}
        {session.authenticated && (
          <>
            <li>
              The roles of the key still apply. Supervising needs the supervisor role.
            </li>
            <li>
              A profile address does not restrict the key: the same key also works with
              the other addresses. To enforce a profile, set{' '}
              <Text code>mcpProfileId</Text> for that key in the configuration of the
              service.
            </li>
          </>
        )}
        {Object.keys(session.scope).length > 0 && (
          <li>
            The scope of the data comes from the key. Only a trusted server in between
            should send <Text code>x-client-uid</Text>, never the agent.
          </li>
        )}
      </ul>
    </Card>
  );
}

function Tools({ resource }: { resource: ReturnType<typeof useTools> }) {
  return (
    <Card title="Available tools">
      <ResourceState resource={resource}>
        {(tools) =>
          tools.length ? (
            <Row gutter={[12, 12]}>
              {tools.map((tool) => (
                <Col xs={24} lg={12} xl={8} key={tool.name}>
                  <Card size="small" style={{ height: '100%' }}>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <Text code>{tool.name}</Text>
                      <Tag color={tool.write ? 'orange' : 'blue'}>
                        {tool.write ? 'Write' : 'Read'}
                      </Tag>
                    </div>
                    <Text type="secondary">{tool.description}</Text>
                  </Card>
                </Col>
              ))}
            </Row>
          ) : (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="No tools available"
            />
          )
        }
      </ResourceState>
    </Card>
  );
}

const useTools = () => useResource('mcp-tools', listMcpTools);

function Profiles() {
  const { message } = App.useApp();
  const { canWrite } = useSession();
  const tools = useTools();
  const profiles = useResource('mcp-profiles', listMcpProfiles);
  const [selected, setSelected] = useState<string>();
  const [editing, setEditing] = useState<McpProfile | 'new'>();

  const remove = async (profile: McpProfile) => {
    try {
      await deleteMcpProfile(profile.id);
      if (selected === profile.id) setSelected(undefined);
      message.success('Profile deleted');
    } catch (reason) {
      message.error((reason as ApiError).message);
    }
    profiles.reload();
  };

  const connect = (profile: McpProfile) => {
    setSelected(profile.id);
    document.querySelector('main')?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <>
      <Connection
        profiles={profiles.data ?? []}
        selected={selected}
        onSelect={setSelected}
      />
      <Card
        title="Profiles"
        style={{ marginBottom: 12 }}
        extra={
          canWrite && (
            <Tooltip title={tools.data ? undefined : 'Waiting for the list of tools'}>
              <Button
                type="primary"
                size="small"
                disabled={!tools.data}
                icon={<FontAwesomeIcon icon={faPlus} />}
                onClick={() => setEditing('new')}
              >
                New profile
              </Button>
            </Tooltip>
          )
        }
      >
        <ResourceState resource={profiles}>
          {(data) => (
            <Table<McpProfile>
              size="small"
              rowKey="id"
              dataSource={data}
              pagination={{ pageSize: 20, hideOnSinglePage: true }}
              locale={{
                emptyText:
                  'There are no profiles yet. A profile limits the tools that an agent sees.',
              }}
              columns={[
                {
                  title: 'Name',
                  render: (_, row) => (
                    <div style={{ overflowWrap: 'anywhere' }}>
                      <Text strong>{row.name}</Text>
                      {row.description && (
                        <div>
                          <Text type="secondary">{row.description}</Text>
                        </div>
                      )}
                    </div>
                  ),
                },
                {
                  title: 'Tools',
                  render: (_, row) => (
                    <Tooltip title={row.allowedTools.join(', ')}>
                      <Tag>{row.allowedTools.length}</Tag>
                    </Tooltip>
                  ),
                },
                {
                  title: 'Mode',
                  render: (_, row) =>
                    row.readOnly ? (
                      <Tag color="success">Read-only</Tag>
                    ) : (
                      <Tag color="orange">Read and write</Tag>
                    ),
                },
                {
                  title: 'Updated',
                  render: (_, row) => formatDate(row.updatedAt),
                },
                {
                  title: 'Actions',
                  align: 'right',
                  render: (_, row) => (
                    <Space size={4}>
                      <Tooltip title="Connect">
                        <Button
                          type="text"
                          size="small"
                          aria-label={`Connect with ${row.name}`}
                          icon={<FontAwesomeIcon icon={faPlug} />}
                          onClick={() => connect(row)}
                        />
                      </Tooltip>
                      {canWrite && (
                        <>
                          <Tooltip title="Edit">
                            <Button
                              type="text"
                              size="small"
                              disabled={!tools.data}
                              aria-label={`Edit ${row.name}`}
                              icon={<FontAwesomeIcon icon={faPen} />}
                              onClick={() => setEditing(row)}
                            />
                          </Tooltip>
                          <Popconfirm
                            title={`Delete ${row.name}?`}
                            description="Agents that use its address, or a key tied to it, lose access."
                            okText="Delete"
                            okButtonProps={{ danger: true }}
                            onConfirm={() => remove(row)}
                          >
                            <Tooltip title="Delete">
                              <Button
                                type="text"
                                size="small"
                                danger
                                aria-label={`Delete ${row.name}`}
                                icon={<FontAwesomeIcon icon={faTrash} />}
                              />
                            </Tooltip>
                          </Popconfirm>
                        </>
                      )}
                    </Space>
                  ),
                },
              ]}
            />
          )}
        </ResourceState>
      </Card>
      <Tools resource={tools} />
      {editing && tools.data && (
        <McpProfileModal
          key={editing === 'new' ? 'new' : editing.id}
          profile={editing === 'new' ? undefined : editing}
          tools={tools.data}
          onClose={() => {
            setEditing(undefined);
            profiles.reload();
          }}
          onSaved={(profile) => {
            message.success('Profile saved');
            setEditing(undefined);
            setSelected(profile.id);
            profiles.reload();
          }}
        />
      )}
    </>
  );
}

function McpPage() {
  const { session, canRead } = useSession();
  const [selected, setSelected] = useState<string>();
  if (!session.mcpEnabled) {
    return (
      <Result
        status="info"
        title="MCP is turned off"
        subTitle="Turn it on in the configuration of the evaluation service."
      />
    );
  }
  return (
    <div style={{ padding: 10 }}>
      <PageHeader
        title="MCP"
        details="Let a coding agent create, read and supervise experiments from its own tools."
      />
      {canRead ? (
        <Profiles />
      ) : (
        <Connection profiles={[]} selected={selected} onSelect={setSelected} />
      )}
    </div>
  );
}

export default McpPage;
