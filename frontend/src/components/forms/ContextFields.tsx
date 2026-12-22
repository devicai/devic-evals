import { Button, Card, Checkbox, Input, InputNumber, Select, Space, Tag, Typography } from 'antd';
import type { ContextVariant } from '../../api';

export async function validateVariants(rows: ContextVariant[] = []) {
  if (new Set(rows.map((v) => v.id)).size !== rows.length)
    throw Error('Use a unique ID for each context variant.');
  for (const v of rows) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/.test(v.id))
      throw Error('Use a short ID with letters, digits, underscores or hyphens.');
    const c = v.compaction,
      o = v.offload;
    if (c?.enabled && c.provider && !c.model?.trim())
      throw Error('Set the compaction model for ' + v.id + ' or clear the provider.');
    if (o?.enabled && o.replacement === 'template' && !o.template?.trim())
      throw Error('Enter replacement text for ' + v.id + '.');
  }
}
const mode = (setting?: { enabled: boolean }) =>
  setting ? (setting.enabled ? 'on' : 'off') : 'inherit';
const modes = [
  { value: 'inherit', label: 'Agent default' },
  { value: 'off', label: 'Disabled' },
  { value: 'on', label: 'Custom' },
];
const units = [
  { value: 'exchange', label: 'Assistant steps' },
  { value: 'user', label: 'User turns' },
];
const grid = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit,minmax(min(215px,100%),1fr))',
  gap: 12,
  marginBlock: 12,
};
const full = { width: '100%' };
export function ContextFields({
  value = [],
  onChange,
}: {
  value?: ContextVariant[];
  onChange?: (rows: ContextVariant[]) => void;
}) {
  function update(index: number, patch: Partial<ContextVariant>) {
    onChange?.(value.map((v, i) => (index === i ? { ...v, ...patch } : v)));
  }
  return (
    <Card size="small" title="Context variants" style={{ marginBottom: 8 }}>
      <Typography.Paragraph type="secondary">
        Compare the same cases across context policies. Leave this empty to use the agent settings.
        The first variant of the first model and effort is the baseline.
      </Typography.Paragraph>
      {value.map((row, i) => {
        const c = row.compaction,
          o = row.offload;
        const set = (patch: Partial<ContextVariant>) => update(i, patch);
        return (
          <Card
            size="small"
            key={i}
            style={{ marginBottom: 12 }}
            title={
              <Space>
                {i === 0 && <Tag color="blue">Baseline</Tag>}
                <Input
                  aria-label="Variant ID"
                  maxLength={48}
                  style={{ width: 145 }}
                  value={row.id}
                  onChange={(e) => set({ id: e.target.value })}
                />
              </Space>
            }
            extra={
              <Button
                type="text"
                size="small"
                onClick={() => onChange(value.filter((_, index) => index !== i))}
              >
                Remove
              </Button>
            }
          >
            <div style={grid}>
              <label>
                Compaction
                <Select
                  aria-label="Compaction"
                  style={full}
                  value={mode(c)}
                  options={modes}
                  onChange={(v) =>
                    set({
                      compaction:
                        v === 'inherit'
                          ? undefined
                          : v === 'off'
                            ? { enabled: false }
                            : {
                                enabled: true,
                                triggerTokens: 32000,
                                unit: 'exchange',
                                keepRecentTurns: 3,
                                outputFormat: 'json',
                              },
                    })
                  }
                />
              </label>
              <label>
                Context offload
                <Select
                  aria-label="Context offload"
                  style={full}
                  value={mode(o)}
                  options={modes}
                  onChange={(v) =>
                    set({
                      offload:
                        v === 'inherit'
                          ? undefined
                          : v === 'off'
                            ? { enabled: false }
                            : {
                                enabled: true,
                                keepTurns: 3,
                                unit: 'exchange',
                                replacement: 'summary',
                                keepUserMessages: true,
                              },
                    })
                  }
                />
              </label>
            </div>
            {c?.enabled && (
              <>
                <Typography.Text strong>Checkpoint summary</Typography.Text>
                <div style={grid}>
                  <label>
                    Trigger at tokens
                    <InputNumber
                      style={full}
                      min={1}
                      max={10000000}
                      precision={0}
                      value={c.triggerTokens}
                      onChange={(n) => set({ compaction: { ...c, triggerTokens: n ?? 32000 } })}
                    />
                  </label>
                  <label>
                    Keep recent
                    <InputNumber
                      style={full}
                      min={1}
                      precision={0}
                      value={c.keepRecentTurns}
                      onChange={(n) => set({ compaction: { ...c, keepRecentTurns: n ?? 3 } })}
                    />
                  </label>
                  <label>
                    Count by
                    <Select
                      style={full}
                      options={units}
                      value={c.unit}
                      onChange={(unit) => set({ compaction: { ...c, unit } })}
                    />
                  </label>
                  <label>
                    Compaction model
                    <Input
                      placeholder="Executor model"
                      maxLength={256}
                      value={c.model}
                      onChange={(e) =>
                        set({ compaction: { ...c, model: e.target.value.trim() || undefined } })
                      }
                    />
                  </label>
                  <label>
                    Provider
                    <Input
                      placeholder="Executor provider"
                      maxLength={100}
                      value={c.provider}
                      onChange={(e) =>
                        set({ compaction: { ...c, provider: e.target.value.trim() || undefined } })
                      }
                    />
                  </label>
                  <label>
                    Output format
                    <Select
                      style={full}
                      value={c.outputFormat}
                      options={[
                        { value: 'json', label: 'Structured JSON' },
                        { value: 'text', label: 'Plain text' },
                        { value: 'markdown', label: 'Markdown' },
                      ]}
                      onChange={(outputFormat) => set({ compaction: { ...c, outputFormat } })}
                    />
                  </label>
                  <label>
                    Summary token cap
                    <InputNumber
                      placeholder="Adaptive"
                      min={400}
                      precision={0}
                      style={full}
                      value={c.maxCheckpointTokens}
                      onChange={(n) =>
                        set({ compaction: { ...c, maxCheckpointTokens: n ?? undefined } })
                      }
                    />
                  </label>
                  <label>
                    Recent token budget
                    <InputNumber
                      placeholder="20,000"
                      min={1}
                      precision={0}
                      style={full}
                      value={c.keepRecentTokens}
                      onChange={(n) =>
                        set({ compaction: { ...c, keepRecentTokens: n ?? undefined } })
                      }
                    />
                  </label>
                </div>
                <label>
                  Compaction prompt
                  <Input.TextArea
                    aria-label="Compaction prompt"
                    rows={3}
                    maxLength={16000}
                    placeholder="Use the host prompt"
                    value={c.prompt}
                    onChange={(e) =>
                      set({ compaction: { ...c, prompt: e.target.value || undefined } })
                    }
                  />
                </label>
                <Checkbox
                  style={{ marginBlock: 10 }}
                  checked={c.preserveFacts !== false}
                  onChange={(e) => set({ compaction: { ...c, preserveFacts: e.target.checked } })}
                >
                  Preserve extracted facts
                </Checkbox>
              </>
            )}
            {o?.enabled && (
              <>
                <div>
                  <Typography.Text strong>Older context</Typography.Text>
                </div>
                <div style={grid}>
                  <label>
                    Keep recent
                    <InputNumber
                      style={full}
                      min={1}
                      precision={0}
                      value={o.keepTurns}
                      onChange={(n) => set({ offload: { ...o, keepTurns: n ?? 1 } })}
                    />
                  </label>
                  <label>
                    Count by
                    <Select
                      style={full}
                      options={units}
                      value={o.unit}
                      onChange={(unit) => set({ offload: { ...o, unit } })}
                    />
                  </label>
                  <label>
                    Replace older content with
                    <Select
                      style={full}
                      value={o.replacement}
                      options={[
                        { value: 'summary', label: 'Condensed summary' },
                        { value: 'template', label: 'Custom text' },
                        { value: 'omit', label: 'Nothing' },
                      ]}
                      onChange={(replacement) =>
                        set({
                          offload: {
                            ...o,
                            replacement,
                            template:
                              replacement === 'template'
                                ? 'Earlier context ({{count}} messages)\n{{summary}}'
                                : undefined,
                          },
                        })
                      }
                    />
                  </label>
                </div>
                {o.replacement === 'template' && (
                  <label>
                    Replacement text · {'{{count}}'} and {'{{summary}}'} are optional
                    <Input.TextArea
                      aria-label="Replacement text"
                      rows={3}
                      maxLength={16000}
                      value={o.template}
                      onChange={(e) => set({ offload: { ...o, template: e.target.value } })}
                    />
                  </label>
                )}
                <Checkbox
                  checked={o.keepUserMessages}
                  onChange={(e) => set({ offload: { ...o, keepUserMessages: e.target.checked } })}
                >
                  Always keep user messages
                </Checkbox>
              </>
            )}
          </Card>
        );
      })}
      <Button
        disabled={value.length >= 32}
        onClick={() => {
          if (!value.length)
            return onChange([
              { id: 'control' },
              {
                id: 'short',
                offload: {
                  enabled: true,
                  unit: 'exchange',
                  keepTurns: 3,
                  keepUserMessages: true,
                  replacement: 'summary',
                },
              },
            ]);
          let i = value.length + 1;
          while (value.some((v) => v.id === 'variant-' + i)) i++;
          onChange([...value, { id: 'variant-' + i }]);
        }}
      >
        {value.length ? 'Add variant' : 'Compare context settings'}
      </Button>
      {!!value.length && (
        <Typography.Paragraph style={{ marginTop: 10, marginBottom: 0 }} type="secondary">
          Assistant steps include tool replies. A single user turn can contain many steps.
          Compaction runs before offload and requires enough older history. Check the timeline for
          skipped checkpoints.
        </Typography.Paragraph>
      )}
    </Card>
  );
}
