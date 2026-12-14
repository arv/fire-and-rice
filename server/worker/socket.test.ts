import {describe, expect, it} from 'vitest';
import {ACCOUNT_HEADER, accountFromHeader, accountHeader} from './socket.ts';

function withHeader(value?: string): Request {
  return new Request(
    'https://fireandrice.app/relay',
    value === undefined ? {} : {headers: {[ACCOUNT_HEADER]: value}},
  );
}

describe('the account header', () => {
  it('carries the account to the object, any name included', () => {
    const account = {
      userId: 'u1',
      session: 'ab12',
      name: '健二 Ōta',
      expiresMs: 1_800_000_000_000,
    };
    expect(accountFromHeader(withHeader(accountHeader(account)))).toEqual(
      account,
    );
  });

  it('is a guest when absent, unreadable or short of a field', () => {
    expect(accountFromHeader(withHeader())).toBeUndefined();
    expect(accountFromHeader(withHeader('%E0%A4%A'))).toBeUndefined();
    expect(accountFromHeader(withHeader('{nope'))).toBeUndefined();
    expect(
      accountFromHeader(
        withHeader(
          encodeURIComponent(
            JSON.stringify({userId: 'u1', session: 's', name: 'K'}),
          ),
        ),
      ),
    ).toBeUndefined();
  });
});
