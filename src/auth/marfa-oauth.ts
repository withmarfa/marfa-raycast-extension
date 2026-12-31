import { join } from 'node:path';
import {
  environment,
  getPreferenceValues,
  LocalStorage,
  OAuth,
  showToast,
  Toast,
} from '@raycast/api';
import { serverOrigin } from './issuer';
import { rememberSignedIn } from './session-credential';
import { askForConsentNextTime, grantedScope, signIn, type Raycast } from './sign-in';

const raycast: Raycast = {
  oauth: new OAuth.PKCEClient({
    redirectMethod: OAuth.RedirectMethod.Web,
    providerName: 'Marfa',
    providerIcon: 'icon.png',
    providerId: 'marfa',
    description: 'Sign in to your Marfa server.',
  }),
  storage: LocalStorage,
  lockFile: join(environment.supportPath, 'tokens.lock'),
  async announceReconsent(missing) {
    await showToast({
      style: Toast.Style.Animated,
      title: 'Marfa needs a fresh sign-in',
      message: `This server offers ${String(missing)} more than your last sign-in granted.`,
    });
  },
};

const issuer = () => serverOrigin(getPreferenceValues<Preferences>().apiUrl);

export async function requestConsentOnNextLaunch(): Promise<void> {
  await askForConsentNextTime(issuer(), raycast);
}

export function signedInScope(): Promise<string> {
  return grantedScope(issuer(), raycast);
}

let signingIn: Promise<void> | undefined;

// Shared, because Raycast 2.18.1 runs a command in React's strict mode unless it is a store build, and
// that starts it twice.
export function authorize(): Promise<void> {
  signingIn ??= signIn(issuer(), raycast)
    .then(rememberSignedIn)
    .finally(() => {
      signingIn = undefined;
    });
  return signingIn;
}
