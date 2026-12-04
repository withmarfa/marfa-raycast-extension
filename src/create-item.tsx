import { Form, getPreferenceValues, type LaunchProps } from '@raycast/api';
import { usePromise } from '@raycast/utils';
import { withMarfaAccessToken } from './auth/with-marfa-access-token';
import { readSelection } from './capture-source';
import { clipboardType } from './clipboard';
import { CaptureForm } from './components/CaptureForm';
import { NOTE_TYPE } from './display';
import { useRegistry } from './use-registry';

function CreateItem(props: LaunchProps<{ draftValues: Form.Values }>) {
  const { defaultCaptureType } = getPreferenceValues<Preferences>();
  const { registry, isLoading } = useRegistry();
  // A draft is what the person was writing, so a selection does not replace it.
  const selection = usePromise(readSelection, [], { execute: !props.draftValues });

  // A form control takes its starting value once, so nothing renders until the selection is read.
  if (selection.isLoading) return <Form isLoading />;

  const preferred = defaultCaptureType?.trim() || NOTE_TYPE;
  return (
    <CaptureForm
      registry={registry}
      registryLoading={isLoading}
      initialType={selection.data ? clipboardType(selection.data, preferred) : preferred}
      clipboard={selection.data ?? undefined}
      canUseClipboard
      enableDrafts
      draftValues={props.draftValues}
    />
  );
}

export default withMarfaAccessToken(CreateItem);
