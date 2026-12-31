import {
  Action,
  ActionPanel,
  Detail,
  Form,
  Icon,
  popToRoot,
  showToast,
  Toast,
  useNavigation,
} from '@raycast/api';
import { useState } from 'react';
import { showFailure } from '../feedback';
import {
  belongsToSignIn,
  type Caller,
  changedKeyFields,
  claimedSourcesInfo,
  formatMap,
  heldReach,
  isReservedSource,
  mapIsEditable,
  reachFromForm,
  SOURCE_MAX_LENGTH,
  keyRefusal,
  keyRequest,
  type KeyReach,
  type MapField,
  MAPS,
  GRANTABLE_PERMISSIONS,
  hostPermissionsAreFixed,
  offeredPermissions,
  permissionsForEdit,
  permissionsForWrite,
  type PresetId,
  presetReach,
  presets,
} from '../keys';
import { type ApiKey, createKey, type KeyBody, type Tier, updateKey } from '../marfa';

type Errors = Partial<Record<string, string>>;
const CUSTOM = 'custom';

function describeReach(reach: KeyReach): string {
  const parts = MAPS.flatMap((map) => {
    const lines = formatMap(reach[map.field]);
    return lines ? [`${map.title}: ${lines.split('\n').join(', ')}`] : [];
  });
  const permissions = reach.permissions ?? [];
  parts.push(`Permissions: ${permissions.length > 0 ? permissions.join(', ') : 'none'}`);
  return parts.join('\n');
}

export async function showKeyRefusal(
  error: unknown,
  doing: string,
  caller: Caller,
  setErrors: (errors: Errors) => void = () => undefined,
  submittedSource?: string,
) {
  const refusal = keyRefusal(error, submittedSource, caller.kind === 'sign-in');
  if (!refusal) {
    await showFailure(error, doing);
    return;
  }
  if (refusal.field) setErrors({ [refusal.field]: refusal.message });
  await showToast({
    style: Toast.Style.Failure,
    title: `${doing} failed`,
    message: refusal.message,
  });
}

function ReachFields({
  start,
  permissions,
  sourcesInfo,
  errors,
  onEdit,
}: {
  start: KeyReach;
  permissions: typeof GRANTABLE_PERMISSIONS;
  sourcesInfo: string;
  errors: Errors;
  onEdit: (field: string) => void;
}) {
  return (
    <>
      <Form.Separator />
      {hostPermissionsAreFixed(start.permissions) ? (
        <Form.Description
          title="Permissions"
          text={`${(start.permissions ?? []).join(', ')}\n\nThis key holds connectors.host, which only the server can give. Its permissions stay as they are.`}
        />
      ) : (
        <Form.TagPicker
          id="permissions"
          title="Permissions"
          defaultValue={start.permissions ?? []}
          error={errors.permissions}
          onChange={() => onEdit('permissions')}
        >
          {permissions.map((permission) => (
            <Form.TagPicker.Item
              key={permission.name}
              value={permission.name}
              title={`${permission.name}: ${permission.says}`}
            />
          ))}
        </Form.TagPicker>
      )}
      {MAPS.map((map) =>
        mapIsEditable(start[map.field as MapField], map.levels) ? (
          <Form.TextArea
            key={map.field}
            id={map.field}
            title={map.title}
            placeholder={map.example}
            info={`One pattern=level a line, such as ${map.example} or *=${map.levels[1] ?? 'read'}. The level is ${map.levels.join(', ')}.`}
            defaultValue={formatMap(start[map.field as MapField])}
            error={errors[map.field]}
            onChange={() => onEdit(map.field)}
          />
        ) : (
          <Form.Description
            key={map.field}
            title={map.title}
            text={`${JSON.stringify(start[map.field as MapField])}\n\nThis map holds a pattern lines cannot show exactly, so it is kept as it is. Change it with the CLI.`}
          />
        ),
      )}
      <Form.TextField
        id="sources"
        title="Also Writes As"
        placeholder="another-source"
        info={sourcesInfo}
        defaultValue={(start.sources ?? []).join(', ')}
        error={errors.sources}
        onChange={() => onEdit('sources')}
      />
    </>
  );
}

function TierField({ value }: { value?: Tier }) {
  return (
    <Form.Dropdown id="default_tier" title="Default Tier" defaultValue={value ?? 'library'}>
      <Form.Dropdown.Item value="library" title="Library" />
      <Form.Dropdown.Item value="feed" title="Feed" />
    </Form.Dropdown>
  );
}

export function CreateKeyForm({ caller, onCreated }: { caller: Caller; onCreated: () => void }) {
  const { pop, push } = useNavigation();
  const options = presets(caller);
  const [preset, setPreset] = useState<string>(options.length > 0 ? 'content-write' : CUSTOM);
  const [errors, setErrors] = useState<Errors>({});
  const clear = (field: string) => setErrors((current) => ({ ...current, [field]: undefined }));
  const custom = preset === CUSTOM;
  const held = heldReach(caller);
  const chosen = options.find((option) => option.id === preset);

  async function create(values: Form.Values) {
    const label = String(values.label ?? '').trim();
    const source = String(values.source ?? '').trim();
    const found: Errors = {};
    if (!label) found.label = 'Name the key';
    if (!source) found.source = 'Give the key its own source';
    else if (isReservedSource(source)) found.source = 'That prefix is reserved to the server';
    else if (source.length > SOURCE_MAX_LENGTH)
      found.source = `A source is at most ${String(SOURCE_MAX_LENGTH)} characters`;
    let reach: KeyReach;
    if (custom) {
      const read = reachFromForm(values);
      if ('errors' in read) Object.assign(found, read.errors);
      reach = 'reach' in read ? read.reach : {};
      reach.permissions = permissionsForWrite(reach.permissions);
      if (reach.sources?.includes(source)) {
        found.sources = 'A key writes as its own source already; claim only others';
      }
    } else {
      reach = presetReach(preset as PresetId, caller);
    }
    if (Object.values(found).some(Boolean)) {
      setErrors(found);
      return;
    }

    const toast = await showToast({ style: Toast.Style.Animated, title: 'Minting' });
    try {
      const tier: Tier = values.default_tier === 'feed' ? 'feed' : 'library';
      const created = await createKey(
        keyRequest(caller, { label, source, default_tier: tier }, reach) as Parameters<
          typeof createKey
        >[0],
      );
      await toast.hide();
      onCreated();
      // Replaces the form, so going back from the new key lands on the list, not a used form.
      pop();
      push(<KeyCreated label={created.label} secret={created.key} />);
    } catch (error) {
      await toast.hide();
      await showKeyRefusal(error, 'Minting the key', caller, setErrors, source);
    }
  }

  return (
    <Form
      navigationTitle="Create Key"
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Create Key" icon={Icon.Plus} onSubmit={create} />
        </ActionPanel>
      }
    >
      <Form.TextField
        id="label"
        title="Label"
        placeholder="Raycast on the laptop"
        error={errors.label}
        onChange={() => clear('label')}
      />
      <Form.TextField
        id="source"
        title="Source"
        placeholder="raycast-laptop"
        info="What everything this key writes is stamped with. Each key's source is its own, and it cannot change later."
        error={errors.source}
        onChange={() => clear('source')}
      />
      <TierField />
      <Form.Dropdown id="preset" title="Reach" value={preset} onChange={setPreset}>
        {options.map((option) => (
          <Form.Dropdown.Item key={option.id} value={option.id} title={option.title} />
        ))}
        <Form.Dropdown.Item value={CUSTOM} title="Custom" />
      </Form.Dropdown>
      {chosen && (
        <Form.Description
          title="Holds"
          text={
            chosen.id === 'everything'
              ? `${chosen.says}\n\n${describeReach(held)}${(held.sources ?? []).length > 0 ? `\nAlso writes as: ${(held.sources ?? []).join(', ')}` : ''}`
              : `${chosen.says}\n\n${describeReach(presetReach(chosen.id, caller))}`
          }
        />
      )}
      {options.length === 0 && (
        <Form.Description text="Marfa didn’t say what your sign-in can reach, so enter what this key needs. Marfa refuses anything your sign-in doesn’t have." />
      )}
      {belongsToSignIn(caller) && (
        <Form.Description
          title="Belongs To"
          text="Your Raycast sign-in. If you reduce Raycast’s access below what this key has, Marfa revokes the key. When you disconnect Raycast, you can revoke it too. To make a key that doesn’t depend on Raycast, your sign-in needs the keys.manage permission."
        />
      )}
      {custom && (
        <ReachFields
          start={presetReach('content-write', caller)}
          permissions={offeredPermissions(caller)}
          sourcesInfo={claimedSourcesInfo(caller)}
          errors={errors}
          onEdit={clear}
        />
      )}
    </Form>
  );
}

function KeyCreated({ label, secret }: { label: string; secret: string }) {
  return (
    <Detail
      navigationTitle="Key Created"
      markdown={[
        `# ${label}`,
        'Copy the key now. The server keeps only its hash, so it is never shown again.',
        '```',
        secret,
        '```',
      ].join('\n\n')}
      actions={
        <ActionPanel>
          <Action.CopyToClipboard title="Copy Key" content={secret} concealed />
          <Action title="Done" icon={Icon.Check} onAction={() => void popToRoot()} />
        </ActionPanel>
      }
    />
  );
}

export function EditKeyForm({
  apiKey,
  caller,
  onSaved,
}: {
  apiKey: ApiKey;
  caller: Caller;
  onSaved: () => void;
}) {
  const { pop } = useNavigation();
  const [errors, setErrors] = useState<Errors>({});
  const clear = (field: string) => setErrors((current) => ({ ...current, [field]: undefined }));

  async function save(values: Form.Values) {
    const typed = String(values.label ?? '');
    // A label left as it was stays as stored, surrounding spaces and all.
    const label = typed.trim() === apiKey.label.trim() ? apiKey.label : typed.trim();
    // Each map as the form started it, so one left alone is not sent.
    const started = Object.fromEntries(
      MAPS.map((map) => [map.field, formatMap(apiKey[map.field] as Record<string, string>)]),
    );
    const read = reachFromForm(values, started);
    if ('reach' in read) {
      const permissions = permissionsForEdit(read.reach.permissions, apiKey.permissions);
      if (permissions === undefined) delete read.reach.permissions;
      else read.reach.permissions = permissions;
    }
    if (!('errors' in read) && read.reach.sources?.includes(apiKey.source)) {
      setErrors({ sources: 'A key writes as its own source already; claim only others' });
      return;
    }
    if (!label || 'errors' in read) {
      setErrors({
        ...('errors' in read ? read.errors : {}),
        ...(label ? {} : { label: 'Name the key' }),
      });
      return;
    }
    const changes = changedKeyFields(apiKey, {
      ...read.reach,
      label,
      default_tier: values.default_tier === 'feed' ? 'feed' : 'library',
    });
    if (Object.keys(changes).length === 0) {
      pop();
      return;
    }
    const toast = await showToast({ style: Toast.Style.Animated, title: 'Saving' });
    try {
      await updateKey(apiKey.id, changes as Partial<KeyBody>);
      toast.style = Toast.Style.Success;
      toast.title = 'Saved';
      onSaved();
      pop();
    } catch (error) {
      await toast.hide();
      await showKeyRefusal(error, 'Saving the key', caller, setErrors);
    }
  }

  return (
    <Form
      navigationTitle={`Edit ${apiKey.label}`}
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Save" icon={Icon.Check} onSubmit={save} />
        </ActionPanel>
      }
    >
      <Form.TextField
        id="label"
        title="Label"
        defaultValue={apiKey.label}
        error={errors.label}
        onChange={() => clear('label')}
      />
      <Form.Description title="Source" text={`${apiKey.source}, fixed for good`} />
      <TierField value={apiKey.default_tier} />
      <ReachFields
        start={apiKey as KeyReach}
        permissions={GRANTABLE_PERMISSIONS}
        sourcesInfo={claimedSourcesInfo(caller)}
        errors={errors}
        onEdit={clear}
      />
    </Form>
  );
}
