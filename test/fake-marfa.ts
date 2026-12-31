import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { json, text } from 'node:stream/consumers';
import { CONTRACT_HEADER, CONTRACT_VERSION } from '@withmarfa/client';

// The sign-in endpoints of a Marfa server. As in Marfa, a refresh token used twice ends the sign-in.
export async function fakeMarfa(name = '') {
  const marfa = {
    issuer: '',
    // Told apart in the access tokens it gives.
    name,
    scopes: ['offline_access', 'content:read'],
    clients: new Set<string>(),
    registrations: [] as Record<string, unknown>[],
    refreshTokens: new Set(['refresh-0']),
    refreshes: 0,
    exchanges: 0,
    // Answers in place of a path until it is deleted.
    instead: new Map<string, (response: ServerResponse) => void>(),
    // What a refresh waits for before it is answered.
    refreshGate: Promise.resolve(),
    close: () => server.close(),
  };
  let issued = 0;
  const server = createServer((request, response) => {
    const answer = (status: number, body: object) => {
      response.writeHead(status, { [CONTRACT_HEADER]: String(CONTRACT_VERSION) });
      response.end(JSON.stringify(body));
    };
    const tokens = () => {
      issued += 1;
      const refresh_token = `refresh-${String(issued)}`;
      marfa.refreshTokens.add(refresh_token);
      answer(200, {
        access_token: `access-${String(issued)}${marfa.name}`,
        token_type: 'Bearer',
        refresh_token,
        expires_in: 3600,
        scope: marfa.scopes.join(' '),
      });
    };
    const handle = async () => {
      const path = request.url ?? '';
      const instead = marfa.instead.get(path);
      if (instead) return instead(response);
      if (path === '/.well-known/oauth-authorization-server') {
        return answer(200, {
          issuer: marfa.issuer,
          authorization_endpoint: `${marfa.issuer}/authorize`,
          token_endpoint: `${marfa.issuer}/token`,
          registration_endpoint: `${marfa.issuer}/register`,
          revocation_endpoint: `${marfa.issuer}/revoke`,
          response_types_supported: ['code'],
          code_challenge_methods_supported: ['S256'],
          scopes_supported: marfa.scopes,
        });
      }
      if (path === '/register') {
        marfa.registrations.push((await json(request)) as Record<string, unknown>);
        const client_id = `client-${String(marfa.registrations.length)}`;
        marfa.clients.add(client_id);
        return answer(201, { client_id });
      }
      const form = new URLSearchParams(await text(request));
      if (!marfa.clients.has(form.get('client_id') ?? '')) {
        return answer(401, { error: 'invalid_client' });
      }
      if (path === '/revoke') return answer(200, {});
      if (form.get('grant_type') === 'authorization_code') {
        marfa.exchanges += 1;
        return tokens();
      }
      marfa.refreshes += 1;
      await marfa.refreshGate;
      if (marfa.refreshTokens.delete(form.get('refresh_token') ?? '')) return tokens();
      marfa.refreshTokens.clear();
      return answer(400, { error: 'invalid_grant' });
    };
    void handle();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  marfa.issuer = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  return marfa;
}
