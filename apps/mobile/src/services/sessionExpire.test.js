import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { notifySessionExpired, onSessionExpired } from './sessionExpire.js';

describe('sessionExpire', () => {
  it('notifies registered listeners when the session expires', () => {
    let called = 0;
    const unsubscribe = onSessionExpired(() => {
      called += 1;
    });

    notifySessionExpired();
    assert.equal(called, 1);

    unsubscribe();
    notifySessionExpired();
    assert.equal(called, 1);
  });

  it('continues notifying other listeners if one throws', () => {
    let called = 0;
    const unsubscribeA = onSessionExpired(() => {
      throw new Error('listener failure');
    });
    const unsubscribeB = onSessionExpired(() => {
      called += 1;
    });

    notifySessionExpired();
    assert.equal(called, 1);

    unsubscribeA();
    unsubscribeB();
  });
});
