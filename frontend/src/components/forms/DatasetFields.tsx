import { GenerateInput, InputOrigin } from './InputOrigin';
import { Button, Card, Form, Input, Select, type FormInstance } from 'antd';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faPlus } from '@fortawesome/free-solid-svg-icons';
import { toolsProblem, type DatasetDraft } from '../../lib/drafts';
import { ItemCard, nameRules } from './shared';
import { ValueInput, valueRule } from './ValueInput';

const idRules = [
  { required: true, whitespace: true, message: 'Enter an ID' },
  { max: 256, message: 'Use 256 characters or fewer' },
];
const text = { format: 'text' as const, text: '' };
const json = { format: 'json' as const, text: '' };
export const EMPTY_CASE = { id: '', input: text, plan: text, referenceIds: [] };
const EMPTY_STEP = { tool: '', args: json, output: json };

const plus = <FontAwesomeIcon icon={faPlus} />;

function Steps({ reference }: { reference: number }) {
  return (
    <Form.List name={[reference, 'steps']}>
      {(steps, { add, remove }) => (
        <>
          {steps.map((step, index) => (
            <ItemCard key={step.key} title={`Step ${index + 1}`} onRemove={() => remove(step.name)}>
              <Form.Item
                label="Tool"
                name={[step.name, 'tool']}
                rules={[{ required: true, whitespace: true, message: 'Enter the tool name' }]}
              >
                <Input placeholder="get_order" />
              </Form.Item>
              <Form.Item label="Arguments" name={[step.name, 'args']} rules={[valueRule]} required>
                <ValueInput label="Arguments" />
              </Form.Item>
              <Form.Item
                label="Output"
                name={[step.name, 'output']}
                rules={[valueRule]}
                required
                style={{ marginBottom: 0 }}
              >
                <ValueInput label="Output" />
              </Form.Item>
              <Form.Item
                label="Discovery event (optional JSON)"
                name={[step.name, 'control']}
                rules={[
                  {
                    async validator(_, value?: string) {
                      if (value?.trim())
                        try {
                          JSON.parse(value);
                        } catch {
                          throw new Error('Invalid event JSON');
                        }
                    },
                  },
                ]}
              >
                <Input.TextArea
                  autoSize
                  placeholder={'{"kind":"search","names":["get_order"],"source":"recorded"}'}
                />
              </Form.Item>
            </ItemCard>
          ))}
          <Button type="dashed" icon={plus} onClick={() => add(EMPTY_STEP)}>
            Add step
          </Button>
        </>
      )}
    </Form.List>
  );
}

export function DatasetFields({ form }: { form: FormInstance<DatasetDraft> }) {
  const references = Form.useWatch('references', form);
  const referenceIds = [...new Set((references ?? []).map((item) => item?.id).filter(Boolean))];

  return (
    <>
      <Form.Item label="Name" name="name" rules={nameRules}>
        <Input placeholder="Order support" />
      </Form.Item>

      <Card title="Reference runs" style={{ marginBottom: 12 }}>
        <p style={{ marginTop: 0 }}>
          Record the instructions and tools that the agent actually received during each run. Remove
          credentials and personal data.
        </p>
        <Form.List name="references">
          {(fields, { add, remove }) => (
            <>
              {fields.map((field, index) => (
                <ItemCard
                  key={field.key}
                  title={`Reference ${index + 1}`}
                  onRemove={() => remove(field.name)}
                >
                  <Form.Item label="ID" name={[field.name, 'id']} rules={idRules}>
                    <Input placeholder="orders" />
                  </Form.Item>
                  <Form.Item
                    label="System prompt"
                    name={[field.name, 'systemPrompt']}
                    extra="Use the historical instructions. Leave this field untouched if unknown."
                  >
                    <Input.TextArea autoSize={{ minRows: 2, maxRows: 8 }} />
                  </Form.Item>
                  <Form.Item
                    label="Available tools (JSON)"
                    name={[field.name, 'availableTools']}
                    extra="Include tools that were offered but never called. Leave blank if unknown. Use [] if none were available."
                    rules={[
                      {
                        async validator(_, value?: string) {
                          if (!value?.trim()) return;
                          let tools: unknown;
                          try {
                            tools = JSON.parse(value);
                          } catch {
                            throw new Error('Enter a JSON array of tools.');
                          }
                          const error = toolsProblem(tools);
                          if (error) throw new Error(error);
                        },
                      },
                    ]}
                  >
                    <Input.TextArea
                      autoSize={{ minRows: 2, maxRows: 8 }}
                      placeholder={
                        '[{"name":"get_order","description":"Look up an order","inputSchema":{"type":"object"}}]'
                      }
                    />
                  </Form.Item>
                  <Steps reference={field.name} />
                </ItemCard>
              ))}
              <Button
                type="dashed"
                icon={plus}
                onClick={() => add({ id: '', steps: [EMPTY_STEP] })}
              >
                Add reference
              </Button>
            </>
          )}
        </Form.List>
      </Card>

      <Card title="Cases" style={{ marginBottom: 12 }}>
        <Form.List name="cases">
          {(fields, { add, remove }) => (
            <>
              {fields.map((field, index) => (
                <ItemCard
                  key={field.key}
                  title={`Case ${index + 1}`}
                  onRemove={fields.length > 1 ? () => remove(field.name) : undefined}
                >
                  <Form.Item label="ID" name={[field.name, 'id']} rules={idRules}>
                    <Input placeholder="late-order" />
                  </Form.Item>
                  <Form.Item label="Case title (optional)" name={[field.name, 'title']}>
                    <Input maxLength={256} placeholder="Find the order before issuing a refund" />
                  </Form.Item>
                  <Form.Item
                    label="Input"
                    name={[field.name, 'input']}
                    rules={[valueRule]}
                    required
                    extra="What the assistant receives at the start."
                  >
                    <ValueInput label="Input" />
                  </Form.Item>
                  <GenerateInput
                    apply={({ input, inputSource }) => {
                      const base = ['cases', field.name] as const;
                      form.setFieldValue(
                        [...base, 'input'],
                        typeof input === 'string'
                          ? { format: 'text', text: input }
                          : { format: 'json', text: JSON.stringify(input, null, 2) },
                      );
                      form.setFieldValue([...base, 'inputSource'], inputSource);
                      form.setFieldValue([...base, 'inputPreview'], undefined);
                    }}
                  />
                  <Form.Item
                    label="Input origin"
                    name={[field.name, 'inputSource']}
                    extra="Use a dataset reference only for an exact copy. Mark edits and new scenarios as generated."
                  >
                    <InputOrigin references={referenceIds} />
                  </Form.Item>
                  <Form.Item
                    label="Preview (optional)"
                    name={[field.name, 'inputPreview']}
                    extra="Display only. Long inputs get an automatic preview."
                  >
                    <Input.TextArea rows={2} maxLength={32000} />
                  </Form.Item>
                  <Form.Item
                    label="Plan for the supervisor"
                    name={[field.name, 'plan']}
                    rules={[valueRule]}
                    required
                    extra="The goal and what the assistant must not do. The assistant never sees it."
                  >
                    <ValueInput label="Plan for the supervisor" />
                  </Form.Item>
                  <Form.List
                    name={[field.name, 'expectations']}
                    rules={[
                      {
                        validator: async (_, points = []) => {
                          const ids = points.map((point) => point?.id);
                          if (new Set(ids).size !== ids.length)
                            throw new Error('Use different expectation IDs');
                        },
                      },
                    ]}
                  >
                    {(points, actions, { errors }) => (
                      <div style={{ marginBottom: 18 }}>
                        {points.map((point) => (
                          <div
                            key={point.key}
                            style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}
                          >
                            <Form.Item
                              label="Expectation ID"
                              name={[point.name, 'id']}
                              rules={idRules}
                            >
                              <Input placeholder="lookup" />
                            </Form.Item>
                            <Form.Item
                              label="Expected behavior"
                              style={{ flex: '1 1 200px' }}
                              name={[point.name, 'text']}
                              rules={[{ required: true, whitespace: true }]}
                            >
                              <Input.TextArea autoSize maxLength={32000} />
                            </Form.Item>
                            <Button type="text" onClick={() => actions.remove(point.name)}>
                              Remove
                            </Button>
                          </div>
                        ))}
                        <Button type="dashed" onClick={() => actions.add({})}>
                          + Add expectation
                        </Button>
                        <Form.ErrorList errors={errors} />
                        {points.length > 0 && (
                          <p>
                            Include assessments in the run result schema to grade each expectation
                            by ID.
                          </p>
                        )}
                      </div>
                    )}
                  </Form.List>
                  <Form.Item
                    label="References"
                    name={[field.name, 'referenceIds']}
                    style={{ marginBottom: 0 }}
                    extra="The supervisor can only read the references chosen here."
                    rules={[
                      {
                        validator: (_, value: string[] = []) => {
                          const gone = value.filter((id) => !referenceIds.includes(id));
                          return gone.length
                            ? Promise.reject(new Error(`There is no reference ${gone.join(', ')}`))
                            : Promise.resolve();
                        },
                      },
                    ]}
                  >
                    <Select
                      mode="multiple"
                      placeholder="None"
                      notFoundContent="Add a reference first"
                      options={referenceIds.map((id) => ({ value: id, label: id }))}
                    />
                  </Form.Item>
                </ItemCard>
              ))}
              <Button type="dashed" icon={plus} onClick={() => add(EMPTY_CASE)}>
                Add case
              </Button>
            </>
          )}
        </Form.List>
      </Card>
    </>
  );
}
