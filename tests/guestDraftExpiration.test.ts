import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEMO_PRELOADED_CLIENT,
  DEMO_PRELOADED_LINES,
  isDraftExpired,
  defaultGuestDraft,
  hydrateGuestDraft,
  SEVEN_DAYS_MS,
} from '../src/lib/guestDraft.ts';

describe('Guest Draft Expiration & Today Reset', () => {
  it('preloaded client has valid name and SIREN for B2B compliance', () => {
    assert.equal(DEMO_PRELOADED_CLIENT.name, 'Acme Studio SARL');
    assert.equal(DEMO_PRELOADED_CLIENT.type, 'b2b');
    assert.equal(DEMO_PRELOADED_CLIENT.siren, '803245912');
  });

  it('preloaded lines contain exactly the 2 Lot 12 demo items', () => {
    assert.equal(DEMO_PRELOADED_LINES.length, 2);
    assert.equal(DEMO_PRELOADED_LINES[0].description, 'Création de site vitrine responsive');
    assert.equal(DEMO_PRELOADED_LINES[0].unitPrice, 1200);
    assert.equal(DEMO_PRELOADED_LINES[1].description, 'Maintenance et support mensuel');
    assert.equal(DEMO_PRELOADED_LINES[1].unitPrice, 350);
  });

  it('isDraftExpired returns true if draft has no updated_at timestamp', () => {
    assert.equal(isDraftExpired(undefined), true);
    assert.equal(isDraftExpired(null), true);
    assert.equal(isDraftExpired("not a number"), true);
  });

  it('isDraftExpired returns true if draft is older than 7 days', () => {
    const eightDaysAgo = Date.now() - (8 * 24 * 60 * 60 * 1000);
    assert.equal(isDraftExpired(eightDaysAgo), true);
  });

  it('isDraftExpired returns false if draft is within 7 days', () => {
    const twoDaysAgo = Date.now() - (2 * 24 * 60 * 60 * 1000);
    assert.equal(isDraftExpired(twoDaysAgo), false);
  });

  it('hydrateGuestDraft resets completely to demo preloaded data if expired (> 7 days)', () => {
    const expiredDraft = JSON.stringify({
      clientName: 'Client Ancien',
      issueDate: '2026-09-11',
      dueDate: '2026-10-11',
      updated_at: Date.now() - (10 * 24 * 60 * 60 * 1000),
      lines: [{ description: 'Prestation oubliée', quantity: 1, unitPrice: 50, nature: 'service' }]
    });

    const hydrated = hydrateGuestDraft(expiredDraft);
    assert.equal(hydrated.clientName, DEMO_PRELOADED_CLIENT.name);
    assert.equal(hydrated.lines.length, 2);
    assert.equal(hydrated.lines[0].description, 'Création de site vitrine responsive');
  });

  it('hydrateGuestDraft resets completely to demo preloaded data if timestamp is missing', () => {
    const draftNoTimestamp = JSON.stringify({
      clientName: 'Client Sans Date',
      issueDate: '2026-09-11',
      lines: []
    });

    const hydrated = hydrateGuestDraft(draftNoTimestamp);
    assert.equal(hydrated.clientName, DEMO_PRELOADED_CLIENT.name);
    assert.equal(hydrated.lines.length, 2);
  });

  it('hydrateGuestDraft resets issueDate and dueDate to TODAY on fresh draft (< 7 days)', () => {
    const fixedNow = new Date('2026-11-27T12:00:00.000Z');
    const twoDaysAgo = fixedNow.getTime() - (2 * 24 * 60 * 60 * 1000);

    const freshDraft = JSON.stringify({
      clientName: 'Client Actif',
      clientEmail: 'contact@actif.fr',
      clientType: 'b2b',
      issueDate: '2026-09-11', // Stale date from September
      dueDate: '2026-10-11',   // Stale due date
      paymentTerms: '30d',
      note: 'Note persistée',
      updated_at: twoDaysAgo,
      lines: [{ description: 'Développement API', quantity: 2, unitPrice: 600, nature: 'service' }]
    });

    const hydrated = hydrateGuestDraft(freshDraft, fixedNow);
    assert.equal(hydrated.clientName, 'Client Actif');
    assert.equal(hydrated.note, 'Note persistée');
    assert.equal(hydrated.lines[0].description, 'Développement API');

    // Dates MUST be reset to today!
    assert.equal(hydrated.issueDate, '2026-11-27');
    assert.equal(hydrated.dueDate, '2026-12-27');
    assert.notEqual(hydrated.issueDate, '2026-09-11');
  });
});
